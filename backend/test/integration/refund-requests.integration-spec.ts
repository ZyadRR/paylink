import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { LedgerEntry } from '../../src/wallet/entities/ledger-entry.entity';
import {
  createIntegrationDataSource,
  integrationDatabaseUrl,
} from './test-data-source';

process.env.DATABASE_URL ??= integrationDatabaseUrl;
process.env.JWT_SECRET ??= 'phase5-refund-requests-test-secret';

describe('Phase 5 refund requests (FR-27, Postgres integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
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
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    const hasRefundRequests = await tableExists('refund_requests');
    if (hasRefundRequests) {
      await dataSource.query(
        'TRUNCATE TABLE "refund_requests", "audit_logs", "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
      );
    } else {
      await dataSource.query(
        'TRUNCATE TABLE "audit_logs", "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
      );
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
    const email = `rr-${role.toLowerCase()}-${userSeq}-${Date.now()}@example.com`;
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

  it('creates refund_requests table with partial unique index for PENDING and APPROVED', async () => {
    expect(await tableExists('refund_requests')).toBe(true);

    const indexes = (await dataSource.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'refund_requests'
         AND indexname = 'uq_refund_requests_active_payment'`,
    )) as Array<{ indexname: string }>;
    expect(indexes).toHaveLength(1);
  });

  it('creates a PENDING refund request, blocks duplicates, and allows a new request after rejection', async () => {
    const alice = await createUserAndLogin('CUSTOMER');
    const support = await createUserAndLogin('SUPPORT');

    const createRes = await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '42', reason: 'Biller did not confirm' })
      .expect(201);

    expect(createRes.body).toMatchObject({
      paymentId: '42',
      userId: alice.userId,
      status: 'PENDING',
      decidedBy: null,
      decidedAt: null,
    });

    await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '42', reason: 'Duplicate PENDING' })
      .expect(409);

    const rejectRes = await request(app.getHttpServer())
      .patch(`/refund-requests/${createRes.body.refundRequestId}/reject`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ reason: 'Biller confirmed success' })
      .expect(200);
    expect(rejectRes.body.status).toBe('REJECTED');

    const secondRes = await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '42', reason: 'Customer appeal' })
      .expect(201);
    expect(secondRes.body.status).toBe('PENDING');
  });

  it('prevents a customer from reading or approving/rejecting another customer request, and moves zero money on approval', async () => {
    const alice = await createUserAndLogin('CUSTOMER');
    const bob = await createUserAndLogin('CUSTOMER');
    const support = await createUserAndLogin('SUPPORT');

    const created = await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '99', reason: 'Overcharged' })
      .expect(201);

    // Bob cannot see Alice's request in list or by ID (404 to avoid leaking existence).
    const bobList = await request(app.getHttpServer())
      .get('/refund-requests')
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(200);
    expect(bobList.body).toEqual([]);

    await request(app.getHttpServer())
      .get(`/refund-requests/${created.body.refundRequestId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(404);

    // Neither Bob nor Alice can approve or reject (403).
    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/approve`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/reject`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({})
      .expect(403);

    // SUPPORT approves -> updates status & audit only, zero ledger rows.
    const approved = await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/approve`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ reason: 'Approved by support' })
      .expect(200);

    expect(approved.body).toMatchObject({
      status: 'APPROVED',
      decidedBy: support.userId,
    });
    expect(approved.body.decidedAt).toEqual(expect.any(String));

    // Re-deciding an APPROVED request returns 409.
    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/reject`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({})
      .expect(409);

    // Duplicate request for APPROVED payment is also blocked.
    await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '99', reason: 'Another request' })
      .expect(409);

    const ledgerCount = await dataSource.getRepository(LedgerEntry).count();
    expect(ledgerCount).toBe(0);

    const auditRows = (await dataSource.query(
      `SELECT "actor_user_id", "action", "entity_type", "entity_id"
       FROM "audit_logs" ORDER BY "id" ASC`,
    )) as Array<{
      actor_user_id: string | null;
      action: string;
      entity_type: string;
      entity_id: string;
    }>;
    expect(auditRows.map((r) => r.action)).toEqual([
      'REFUND_REQUEST_CREATED',
      'REFUND_REQUEST_APPROVED',
    ]);
    expect(auditRows[1]).toMatchObject({
      actor_user_id: support.userId,
      entity_type: 'refund_request',
      entity_id: created.body.refundRequestId,
    });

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
    expect(openApiDocument.paths).toHaveProperty('/refund-requests');
    expect(openApiDocument.paths).toHaveProperty(
      '/refund-requests/{refundRequestId}/approve',
    );
  });

  it('enforces refund request roles and takes ownership from the JWT, not the body', async () => {
    const alice = await createUserAndLogin('CUSTOMER');
    const bob = await createUserAndLogin('CUSTOMER');
    const support = await createUserAndLogin('SUPPORT');
    const admin = await createUserAndLogin('ADMIN');
    const agent = await createUserAndLogin('AGENT');

    await request(app.getHttpServer()).get('/refund-requests').expect(401);

    for (const actor of [support, admin, agent]) {
      await request(app.getHttpServer())
        .post('/refund-requests')
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ paymentId: '1001', reason: 'Not allowed' })
        .expect(403);
    }

    await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '1001', reason: 'Spoof', userId: support.userId })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post('/refund-requests')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ paymentId: '1001', reason: 'Legitimate' })
      .expect(201);
    expect(created.body.userId).toBe(alice.userId);
    expect(created.body.userId).not.toBe(support.userId);

    await request(app.getHttpServer())
      .get('/refund-requests')
      .set('Authorization', `Bearer ${agent.token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/refund-requests/${created.body.refundRequestId}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/approve`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/reject`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .get(`/refund-requests/${created.body.refundRequestId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/refund-requests/${created.body.refundRequestId}`)
      .set('Authorization', `Bearer ${support.token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/refund-requests/${created.body.refundRequestId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/refund-requests/${created.body.refundRequestId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/approve`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/refund-requests/${created.body.refundRequestId}/approve`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({})
      .expect(200);
  });
});
