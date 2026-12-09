import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { TopUpMethod } from '../../src/wallet/domain/top-up-method.enum';
import { TopUpStatus } from '../../src/wallet/domain/top-up-status.enum';
import { TopUp } from '../../src/wallet/entities/top-up.entity';
import { Wallet } from '../../src/wallet/entities/wallet.entity';
import {
  createIntegrationDataSource,
  integrationDatabaseUrl,
} from './test-data-source';

process.env.DATABASE_URL ??= integrationDatabaseUrl;
process.env.JWT_SECRET ??= 'phase3-integration-test-secret-only';

describe('Phase 3 account and wallet API (Postgres integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const passwords = {
    alice: 'alice-correct-password',
    bob: 'bob-correct-password',
    support: 'support-correct-password',
  };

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
    await dataSource.query(
      'TRUNCATE TABLE "audit_logs", "ledger_entries", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );
  });

  function register(email: string, password: string) {
    return request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Integration Customer',
        email,
        phone: '01012345678',
        password,
      });
  }

  async function login(email: string, password: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user.password).toBeUndefined();
    expect(response.body.user.passwordHash).toBeUndefined();
    return response.body.accessToken as string;
  }

  it('registers a BASIC customer and wallet without returning a password', async () => {
    const response = await register('alice@example.com', passwords.alice).expect(
      201,
    );

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Role Escalation Attempt',
        email: 'attacker@example.com',
        phone: '01012345679',
        password: 'attacker-password',
        role: 'ADMIN',
      })
      .expect(400);

    expect(response.body.user).toMatchObject({
      email: 'alice@example.com',
      role: 'CUSTOMER',
      verificationLevel: 'BASIC',
    });
    expect(response.body.wallet).toMatchObject({ currency: 'EGP' });
    expect(JSON.stringify(response.body)).not.toContain(passwords.alice);
    expect(response.body.user.passwordHash).toBeUndefined();

    const user = await dataSource.getRepository(User).findOneByOrFail({
      email: 'alice@example.com',
    });
    expect(user.passwordHash).not.toBe(passwords.alice);
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(argon2.verify(user.passwordHash, passwords.alice)).resolves.toBe(
      true,
    );

    const wallet = await dataSource.getRepository(Wallet).findOneBy({
      userId: user.userId,
    });
    expect(wallet).not.toBeNull();
  });

  it('rejects duplicate email and issues a JWT only for valid credentials', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    await register('ALICE@example.com', passwords.alice).expect(409);

    const token = await login('alice@example.com', passwords.alice);
    const tokenClaims = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { iat: number; exp: number };
    expect(tokenClaims.exp - tokenClaims.iat).toBe(3600);

    await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'alice@example.com', password: 'wrong-password' })
      .expect(401);
  });

  it('allows SUPPORT to upgrade BASIC to VERIFIED, but not a customer', async () => {
    const customer = await register('alice@example.com', passwords.alice).expect(
      201,
    );
    const customerToken = await login('alice@example.com', passwords.alice);

    await request(app.getHttpServer())
      .patch(`/accounts/${customer.body.user.userId}/verification`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ verificationLevel: 'VERIFIED' })
      .expect(403);

    const supportPasswordHash = await argon2.hash(passwords.support, {
      type: argon2.argon2id,
    });
    await dataSource.getRepository(User).save({
      fullName: 'Support User',
      email: 'support@example.com',
      phone: '01099999999',
      passwordHash: supportPasswordHash,
      role: 'SUPPORT',
      verificationLevel: 'BASIC',
    });
    const supportToken = await login('support@example.com', passwords.support);

    const response = await request(app.getHttpServer())
      .patch(`/accounts/${customer.body.user.userId}/verification`)
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ verificationLevel: 'VERIFIED' })
      .expect(200);

    expect(response.body.verificationLevel).toBe('VERIFIED');
    const updated = await dataSource.getRepository(User).findOneByOrFail({
      email: 'alice@example.com',
    });
    expect(updated.verificationLevel).toBe('VERIFIED');
  });

  it('registers, logs in, tops up through the simulator, and reads only own wallet data', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    await register('bob@example.com', passwords.bob).expect(201);
    const aliceToken = await login('alice@example.com', passwords.alice);
    const bobToken = await login('bob@example.com', passwords.bob);

    const bobTopUp = await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ amount: '75.00', method: 'SIMULATED_CARD' })
      .expect(201);
    expect(bobTopUp.body.status).toBe('SUCCEEDED');

    const aliceTopUp = await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ amount: '25.50', method: 'SIMULATED_CARD' })
      .expect(201);
    expect(aliceTopUp.body.status).toBe('SUCCEEDED');

    const aliceBalance = await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(aliceBalance.body).toEqual({
      available: '25.50',
      held: '0.00',
      total: '25.50',
    });

    const aliceHistory = await request(app.getHttpServer())
      .get('/wallets/me/transactions')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(aliceHistory.body).toHaveLength(1);
    expect(aliceHistory.body[0].topupId).toBe(aliceTopUp.body.topUpId);
    expect(aliceHistory.body[0].amount).toBe('25.50');

    const bobBalance = await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(bobBalance.body.available).toBe('75.00');
    expect(aliceHistory.body[0].topupId).not.toBe(bobTopUp.body.topUpId);

    const topUps = await dataSource.query(
      `SELECT t."topup_id", t."status", t."wallet_id", l."entry_id"
       FROM "top_ups" t
       JOIN "ledger_entries" l ON l."topup_id" = t."topup_id"
       ORDER BY t."topup_id"`,
    );
    expect(topUps).toHaveLength(2);
    expect(topUps.map((row: { status: string }) => row.status)).toEqual([
      'SUCCEEDED',
      'SUCCEEDED',
    ]);
  });

  it('returns the same top-up result for a repeated idempotency key without crediting twice', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    const token = await login('alice@example.com', passwords.alice);

    const first = await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'topup-retry-key')
      .send({ amount: '30.00', method: TopUpMethod.SIMULATED_CARD })
      .expect(201);
    const second = await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'topup-retry-key')
      .send({ amount: '30.00', method: TopUpMethod.SIMULATED_CARD })
      .expect(201);

    expect(second.body).toEqual(first.body);
    await expect(
      request(app.getHttpServer())
        .get('/wallets/me/balance')
        .set('Authorization', `Bearer ${token}`)
        .expect(200),
    ).resolves.toMatchObject({ body: { available: '30.00' } });
    expect(
      await dataSource.getRepository(TopUp).count({
        where: { idempotencyKey: 'topup-retry-key' },
      }),
    ).toBe(1);
  });

  it('writes exactly one audit row for an idempotent top-up and attributes it to the authenticated user', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    const token = await login('alice@example.com', passwords.alice);
    const alice = await dataSource.getRepository(User).findOneByOrFail({
      email: 'alice@example.com',
    });

    const first = await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'audited-topup-key')
      .send({ amount: '12.00', method: TopUpMethod.SIMULATED_CARD })
      .expect(201);
    const retry = await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'audited-topup-key')
      .send({ amount: '12.00', method: TopUpMethod.SIMULATED_CARD })
      .expect(201);

    expect(retry.body).toEqual(first.body);

    const rows = (await dataSource.query(
      `SELECT "actor_user_id", "action", "entity_type", "reason"
       FROM "audit_logs" ORDER BY "id" ASC`,
    )) as Array<{
      actor_user_id: string | null;
      action: string;
      entity_type: string;
      reason: string | null;
    }>;

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_user_id: alice.userId,
      action: 'WALLET_CREDIT',
      entity_type: 'ledger_entry',
      reason: 'wallet top-up',
    });
  });

  it('recovers a PENDING top-up after a simulated crash and does not credit twice', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    const token = await login('alice@example.com', passwords.alice);
    const topUpService = app.get(
      (await import('../../src/wallet/top-up.service')).TopUpService,
    );
    const originalCompleteCredit = topUpService['completeCredit'].bind(
      topUpService,
    );
    let crashPending = true;
    topUpService['completeCredit'] = async (...args: unknown[]) => {
      await (originalCompleteCredit as (...values: unknown[]) => Promise<void>)(
        ...args,
      );
      if (crashPending) {
        crashPending = false;
        throw new Error('simulated crash after credit and status update');
      }
    };

    try {
      await request(app.getHttpServer())
        .post('/wallets/me/top-ups')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', 'crash-recovery-key')
        .send({ amount: '15.00', method: TopUpMethod.SIMULATED_CARD })
        .expect(500);

      const retry = await request(app.getHttpServer())
        .post('/wallets/me/top-ups')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', 'crash-recovery-key')
        .send({ amount: '15.00', method: TopUpMethod.SIMULATED_CARD })
        .expect(201);

      expect(retry.body.status).toBe(TopUpStatus.SUCCEEDED);
      await expect(
        request(app.getHttpServer())
          .get('/wallets/me/balance')
          .set('Authorization', `Bearer ${token}`)
          .expect(200),
      ).resolves.toMatchObject({ body: { available: '15.00', held: '0.00' } });
      const credits = await dataSource.query(
        `SELECT count(*)::int AS count
         FROM ledger_entries
         WHERE entry_type = 'TOPUP'`,
      );
      expect(credits[0]?.count).toBe(1);
    } finally {
      topUpService['completeCredit'] = originalCompleteCredit;
    }
  });

  it('credits only once when two same-key top-ups are submitted concurrently', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    const token = await login('alice@example.com', passwords.alice);

    const results = await Promise.allSettled(
      [0, 1].map(() =>
        request(app.getHttpServer())
          .post('/wallets/me/top-ups')
          .set('Authorization', `Bearer ${token}`)
          .set('Idempotency-Key', 'concurrent-topup-key')
          .send({ amount: '20.00', method: TopUpMethod.SIMULATED_CARD }),
      ),
    );

    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
    const statuses = results.map(
      (result) => (result as PromiseFulfilledResult<{ status: number }>).value.status,
    );
    expect(statuses).toEqual([201, 201]);
    await expect(
      request(app.getHttpServer())
        .get('/wallets/me/balance')
        .set('Authorization', `Bearer ${token}`)
        .expect(200),
    ).resolves.toMatchObject({ body: { available: '20.00' } });
    expect(
      await dataSource.getRepository(TopUp).count({
        where: { idempotencyKey: 'concurrent-topup-key' },
      }),
    ).toBe(1);
  });

  it('verifies ADMIN approval and validation of PATCH verification requests', async () => {
    const customer = await register('alice@example.com', passwords.alice).expect(
      201,
    );
    const adminHash = await argon2.hash(passwords.support, {
      type: argon2.argon2id,
    });
    await dataSource.getRepository(User).save({
      fullName: 'Admin User',
      email: 'admin@example.com',
      phone: '01099999999',
      passwordHash: adminHash,
      role: 'ADMIN',
      verificationLevel: 'BASIC',
    });
    const adminToken = await login('admin@example.com', passwords.support);

    await request(app.getHttpServer())
      .patch(`/accounts/${customer.body.user.userId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verificationLevel: 'BASIC' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/accounts/999999/verification')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verificationLevel: 'VERIFIED' })
      .expect(404);

    const first = await request(app.getHttpServer())
      .patch(`/accounts/${customer.body.user.userId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verificationLevel: 'VERIFIED' })
      .expect(200);
    const second = await request(app.getHttpServer())
      .patch(`/accounts/${customer.body.user.userId}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verificationLevel: 'VERIFIED' })
      .expect(200);

    expect(first.body).toEqual(second.body);
    expect(second.body.verificationLevel).toBe('VERIFIED');
  });

  it('rejects expired and tampered JWTs on a protected endpoint', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    const token = await login('alice@example.com', passwords.alice);
    const jwt = app.get(JwtService);
    const claims = { sub: '1', role: 'CUSTOMER' };
    const expiredToken = await jwt.signAsync(claims, { expiresIn: -1 });
    const parts = token.split('.');
    parts[1] = Buffer.from(
      JSON.stringify({ sub: '1', role: 'ADMIN' }),
    ).toString('base64url');

    await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .set('Authorization', `Bearer ${parts.join('.')}`)
      .expect(401);
  });

  it('configures the JWT lifetime with JWT_EXPIRES_IN', async () => {
    await register('alice@example.com', passwords.alice).expect(201);
    const token = await login('alice@example.com', passwords.alice);
    const claims = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { iat: number; exp: number };
    const lifetime = process.env.JWT_EXPIRES_IN ?? '1h';
    const expectedSeconds = lifetime === '2h' ? 7200 : 3600;

    expect(claims.exp - claims.iat).toBe(expectedSeconds);
  });

  it('validates request DTOs, requires authentication, and publishes OpenAPI routes', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'not-an-email' })
      .expect(400);

    await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .expect(401);

    const token = await (async () => {
      await register('alice@example.com', passwords.alice).expect(201);
      return login('alice@example.com', passwords.alice);
    })();

    await request(app.getHttpServer())
      .post('/wallets/me/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 10, method: 'SIMULATED_CARD' })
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
    expect(openApiDocument.paths).toHaveProperty('/auth/register');
    expect(openApiDocument.paths).toHaveProperty('/wallets/me/balance');
    expect(openApiDocument.paths).toHaveProperty('/wallets/me/top-ups');
  });
});
