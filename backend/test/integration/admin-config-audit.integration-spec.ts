import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { AuditService } from '../../src/audit/audit.service';
import { ServiceType } from '../../src/fee/domain/service-type.enum';
import { FeeService } from '../../src/fee/fee.service';
import { LimitService, VerificationLevel } from '../../src/limit';
import {
  createIntegrationDataSource,
  integrationDatabaseUrl,
} from './test-data-source';

process.env.DATABASE_URL ??= integrationDatabaseUrl;
process.env.JWT_SECRET ??= 'phase5-integration-test-secret-only';

describe('Phase 5 admin config, limits and audit (Postgres integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let feeService: FeeService;
  let limitService: LimitService;
  let auditService: AuditService;
  let userSeq = 0;

  beforeAll(async () => {
    const migrationDataSource = createIntegrationDataSource();
    await migrationDataSource.initialize();
    await migrationDataSource.runMigrations();
    await migrationDataSource.destroy();

    const { AppModule } = await import('../../src/app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    dataSource = app.get(DataSource);
    feeService = app.get(FeeService);
    limitService = app.get(LimitService);
    auditService = app.get(AuditService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );
    const hasAudit = await tableExists('audit_logs');
    if (hasAudit) {
      await dataSource.query('TRUNCATE TABLE "audit_logs" RESTART IDENTITY');
    }
    await dataSource.query('DELETE FROM "promotions"');
    await dataSource.query(`
      UPDATE "fee_rules"
      SET "fixed_amount" = CASE "service_type"
        WHEN 'ELECTRICITY' THEN 2.50
        WHEN 'WATER' THEN 2.50
        ELSE NULL
      END,
      "percentage" = CASE WHEN "service_type" = 'MOBILE_TOPUP' THEN 0.0150 ELSE NULL END,
      "minimum_amount" = CASE WHEN "service_type" = 'MOBILE_TOPUP' THEN 1.00 ELSE NULL END,
      "active" = TRUE
    `);
    await dataSource.query(`
      DELETE FROM "fee_rule_tiers"
      WHERE "rule_id" = (SELECT "rule_id" FROM "fee_rules" WHERE "service_type" = 'INTERNET')
    `);
    await dataSource.query(`
      INSERT INTO "fee_rule_tiers" ("rule_id", "up_to_amount", "fee_amount")
      SELECT "rule_id", 200.00, 2.00 FROM "fee_rules" WHERE "service_type" = 'INTERNET'
      UNION ALL
      SELECT "rule_id", NULL, 4.00 FROM "fee_rules" WHERE "service_type" = 'INTERNET'
    `);
    const hasLimits = await tableExists('limit_rules');
    if (hasLimits) {
      await dataSource.query(`
        UPDATE "limit_rules"
        SET "daily_limit" = CASE "verification_level" WHEN 'BASIC' THEN 5000.00 ELSE 30000.00 END,
            "per_payment_min" = 5.00,
            "per_payment_max" = 10000.00
      `);
    }
  });

  async function tableExists(tableName: string): Promise<boolean> {
    const rows = (await dataSource.query(
      `SELECT to_regclass($1) AS name`,
      [`public.${tableName}`],
    )) as Array<{ name: string | null }>;
    return rows[0]?.name === tableName;
  }

  async function createUserAndLogin(role: string): Promise<{
    userId: string;
    token: string;
  }> {
    userSeq += 1;
    const email = `${role.toLowerCase()}-${userSeq}-${Date.now()}@example.com`;
    const password = 'strong-test-password';
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const user = await dataSource.getRepository(User).save({
      fullName: `${role} User`,
      email,
      phone: '01012345678',
      passwordHash,
      role,
      verificationLevel: 'BASIC',
    });

    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    return { userId: user.userId, token: res.body.accessToken as string };
  }

  async function findAuditLogs(): Promise<
    Array<{
      id: string;
      actor_user_id: string | null;
      action: string;
      entity_type: string;
      entity_id: string;
      reason: string | null;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
    }>
  > {
    if (!(await tableExists('audit_logs'))) {
      return [];
    }
    return dataSource.query(
      `SELECT "id", "actor_user_id", "action", "entity_type", "entity_id", "reason", "before", "after"
       FROM "audit_logs"
       ORDER BY "id" ASC`,
    );
  }

  it('creates limit_rules and audit_logs tables with the append-only trigger and seeded limits', async () => {
    expect(await tableExists('limit_rules')).toBe(true);
    expect(await tableExists('audit_logs')).toBe(true);

    const triggers = (await dataSource.query(
      `SELECT tgname FROM pg_trigger WHERE tgname = 'trg_audit_logs_immutable'`,
    )) as Array<{ tgname: string }>;
    expect(triggers).toHaveLength(1);

    await expect(
      limitService.getLimits(VerificationLevel.BASIC),
    ).resolves.toEqual({
      verificationLevel: VerificationLevel.BASIC,
      dailyLimit: '5000.00',
      perPaymentMin: '5.00',
      perPaymentMax: '10000.00',
    });

    await expect(
      limitService.getLimits(VerificationLevel.VERIFIED),
    ).resolves.toEqual({
      verificationLevel: VerificationLevel.VERIFIED,
      dailyLimit: '30000.00',
      perPaymentMin: '5.00',
      perPaymentMax: '10000.00',
    });
  });

  it('enforces ADMIN-only authorization (401 unauthenticated, 403 for CUSTOMER, SUPPORT and AGENT)', async () => {
    await request(app.getHttpServer()).get('/admin/fee-rules').expect(401);

    for (const role of ['CUSTOMER', 'SUPPORT', 'AGENT']) {
      const { token } = await createUserAndLogin(role);
      const auth = `Bearer ${token}`;

      await request(app.getHttpServer())
        .get('/admin/fee-rules')
        .set('Authorization', auth)
        .expect(403);
      await request(app.getHttpServer())
        .put('/admin/fee-rules/ELECTRICITY')
        .set('Authorization', auth)
        .send({ fixedAmount: '3.00' })
        .expect(403);
      await request(app.getHttpServer())
        .get('/admin/promotions')
        .set('Authorization', auth)
        .expect(403);
      await request(app.getHttpServer())
        .post('/admin/promotions')
        .set('Authorization', auth)
        .send({
          serviceType: 'ELECTRICITY',
          feeAmount: '0.00',
          startDate: '2026-06-01T00:00:00Z',
          endDate: '2026-06-30T23:59:59Z',
        })
        .expect(403);
      await request(app.getHttpServer())
        .patch('/admin/promotions/1')
        .set('Authorization', auth)
        .send({ feeAmount: '0.50' })
        .expect(403);
      await request(app.getHttpServer())
        .patch('/admin/promotions/1/deactivate')
        .set('Authorization', auth)
        .send({})
        .expect(403);
      await request(app.getHttpServer())
        .get('/admin/limit-rules')
        .set('Authorization', auth)
        .expect(403);
      await request(app.getHttpServer())
        .patch('/admin/limit-rules/BASIC')
        .set('Authorization', auth)
        .send({ dailyLimit: '6000.00' })
        .expect(403);
    }
  });

  it('updates fees and promotions via admin endpoints and reflects them immediately without redeploy', async () => {
    const { userId: adminId, token } = await createUserAndLogin('ADMIN');
    const auth = `Bearer ${token}`;

    const listRes = await request(app.getHttpServer())
      .get('/admin/fee-rules')
      .set('Authorization', auth)
      .expect(200);
    expect(listRes.body).toHaveLength(4);

    const beforeFee = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '100.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(beforeFee.fee).toBe('2.50');

    const updateRes = await request(app.getHttpServer())
      .put('/admin/fee-rules/ELECTRICITY')
      .set('Authorization', auth)
      .send({ fixedAmount: '3.75', reason: 'Updated electricity tariff' })
      .expect(200);
    expect(updateRes.body.fixedAmount).toBe('3.75');

    const afterFee = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '100.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(afterFee.fee).toBe('3.75');

    const tiersRes = await request(app.getHttpServer())
      .put('/admin/fee-rules/INTERNET')
      .set('Authorization', auth)
      .send({
        tiers: [
          { upToAmount: '150.00', feeAmount: '1.50' },
          { upToAmount: null, feeAmount: '5.50' },
        ],
        reason: 'Adjust internet tiers',
      })
      .expect(200);
    expect(tiersRes.body.tiers).toHaveLength(2);

    const internetFee = await feeService.calculate(
      ServiceType.INTERNET,
      '200.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(internetFee.fee).toBe('5.50');

    const promoRes = await request(app.getHttpServer())
      .post('/admin/promotions')
      .set('Authorization', auth)
      .send({
        serviceType: 'ELECTRICITY',
        feeAmount: '0.00',
        startDate: '2026-06-01T00:00:00Z',
        endDate: '2026-06-30T23:59:59Z',
        reason: 'June waiver',
      })
      .expect(201);
    expect(promoRes.body.active).toBe(true);

    const promoFee = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '100.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(promoFee).toMatchObject({ fee: '0.00', promotion: true });

    await request(app.getHttpServer())
      .patch(`/admin/promotions/${promoRes.body.promotionId}`)
      .set('Authorization', auth)
      .send({ feeAmount: '0.25', reason: 'Partial promo' })
      .expect(200);

    const updatedPromoFee = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '100.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(updatedPromoFee).toMatchObject({ fee: '0.25', promotion: true });

    await request(app.getHttpServer())
      .patch(`/admin/promotions/${promoRes.body.promotionId}/deactivate`)
      .set('Authorization', auth)
      .send({ reason: 'Promo ended' })
      .expect(200);

    const restoredFee = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '100.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(restoredFee).toMatchObject({ fee: '3.75', promotion: false });

    const logs = await findAuditLogs();
    expect(logs).toHaveLength(5);
    // Every admin mutation must attribute the authenticated ADMIN, never null.
    expect(logs.map((log) => log.actor_user_id)).not.toContain(null);
    expect(logs.every((log) => log.actor_user_id === adminId)).toBe(true);
    expect(logs[0]).toMatchObject({
      actor_user_id: adminId,
      action: 'FEE_RULE_UPDATED',
      entity_type: 'fee_rule',
      reason: 'Updated electricity tariff',
      before: expect.objectContaining({ fixedAmount: '2.50' }),
      after: expect.objectContaining({ fixedAmount: '3.75' }),
    });
  });

  it('updates limit rules with audit logging and serves updated values from LimitService', async () => {
    const { userId: adminId, token } = await createUserAndLogin('ADMIN');
    const auth = `Bearer ${token}`;

    const listRes = await request(app.getHttpServer())
      .get('/admin/limit-rules')
      .set('Authorization', auth)
      .expect(200);
    expect(listRes.body).toHaveLength(2);

    const patchRes = await request(app.getHttpServer())
      .patch('/admin/limit-rules/BASIC')
      .set('Authorization', auth)
      .send({
        dailyLimit: '7500.00',
        perPaymentMin: '10.00',
        perPaymentMax: '12000.00',
        reason: 'Seasonal limit increase',
      })
      .expect(200);
    expect(patchRes.body).toMatchObject({
      verificationLevel: 'BASIC',
      dailyLimit: '7500.00',
      perPaymentMin: '10.00',
      perPaymentMax: '12000.00',
    });

    await expect(
      limitService.getLimits(VerificationLevel.BASIC),
    ).resolves.toEqual({
      verificationLevel: VerificationLevel.BASIC,
      dailyLimit: '7500.00',
      perPaymentMin: '10.00',
      perPaymentMax: '12000.00',
    });

    const logs = await findAuditLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      actor_user_id: adminId,
      action: 'LIMIT_RULE_UPDATED',
      entity_type: 'limit_rule',
      entity_id: 'BASIC',
      reason: 'Seasonal limit increase',
    });
  });

  it('validates DTO inputs with 400 and exposes OpenAPI routes', async () => {
    const { token } = await createUserAndLogin('ADMIN');
    const auth = `Bearer ${token}`;

    await request(app.getHttpServer())
      .put('/admin/fee-rules/UNKNOWN_SERVICE')
      .set('Authorization', auth)
      .send({ fixedAmount: '2.50' })
      .expect(400);

    await request(app.getHttpServer())
      .put('/admin/fee-rules/ELECTRICITY')
      .set('Authorization', auth)
      .send({ strategy: 'FIXED', fixedAmount: '2.50' })
      .expect(400);

    await request(app.getHttpServer())
      .put('/admin/fee-rules/ELECTRICITY')
      .set('Authorization', auth)
      .send({ fixedAmount: '2.555' })
      .expect(400);

    await request(app.getHttpServer())
      .put('/admin/fee-rules/INTERNET')
      .set('Authorization', auth)
      .send({
        tiers: [
          { upToAmount: '300.00', feeAmount: '3.00' },
          { upToAmount: '200.00', feeAmount: '2.00' },
        ],
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/admin/promotions')
      .set('Authorization', auth)
      .send({
        serviceType: 'ELECTRICITY',
        feeAmount: '0.00',
        startDate: '2026-07-01T00:00:00Z',
        endDate: '2026-06-01T00:00:00Z',
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/limit-rules/BASIC')
      .set('Authorization', auth)
      .send({ perPaymentMin: '500.00', perPaymentMax: '100.00' })
      .expect(400);

    const openApiDocument = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('PayLink API')
        .setVersion('1.0')
        .addBearerAuth(
          { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
          'access-token',
        )
        .build(),
    );
    expect(openApiDocument.paths).toHaveProperty('/admin/fee-rules');
    expect(openApiDocument.paths).toHaveProperty('/admin/promotions');
    expect(openApiDocument.paths).toHaveProperty('/admin/limit-rules');
  });

  it('rolls back the admin change if the audit insert fails in the same transaction', async () => {
    const { token } = await createUserAndLogin('ADMIN');
    const auth = `Bearer ${token}`;

    const originalRecord = auditService.record.bind(auditService);
    auditService.record = async () => {
      throw new Error('forced audit insert failure');
    };

    try {
      await request(app.getHttpServer())
        .put('/admin/fee-rules/ELECTRICITY')
        .set('Authorization', auth)
        .send({ fixedAmount: '9.99' })
        .expect(500);
    } finally {
      auditService.record = originalRecord;
    }

    const afterFailure = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '100.00',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(afterFailure.fee).toBe('2.50');
    expect(await findAuditLogs()).toHaveLength(0);
  });

  it('blocks UPDATE and DELETE on audit_logs at the database level', async () => {
    const exists = await tableExists('audit_logs');
    let updateBlocked = false;
    let deleteBlocked = false;

    if (exists) {
      await dataSource.transaction(async (manager) => {
        await auditService.record(
          {
            actorUserId: null,
            action: 'TEST_EVENT',
            entityType: 'fee_rule',
            entityId: '1',
          },
          manager,
        );
      });

      try {
        await dataSource.query(
          `UPDATE "audit_logs" SET "action" = 'TAMPERED' WHERE "id" = 1`,
        );
      } catch (error) {
        updateBlocked = /append-only/i.test(String(error));
      }

      try {
        await dataSource.query(`DELETE FROM "audit_logs" WHERE "id" = 1`);
      } catch (error) {
        deleteBlocked = /append-only/i.test(String(error));
      }
    }

    expect(updateBlocked).toBe(true);
    expect(deleteBlocked).toBe(true);
  });
});
