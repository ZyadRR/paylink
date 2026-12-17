import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { Payment } from '../../src/payments/entities/payment.entity';
import { PaymentStatus } from '../../src/payments/payment-status.enum';
import {
  PAYMENT_EVENT_PUBLISHER,
  type PaymentEventPublisher,
} from '../../src/payments/payment-events';
import {
  createIntegrationDataSource,
  integrationDatabaseUrl,
} from './test-data-source';

process.env.DATABASE_URL ??= integrationDatabaseUrl;
process.env.JWT_SECRET ??= 'platform-integration-test-secret';
process.env.NOTIFICATION_RETRY_DELAYS_MS = '0,0';
delete process.env.RABBITMQ_URL; // in-memory bus: same routing, no broker needed

describe('Platform: events, notifications, reconciliation, support (Postgres integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let publisher: PaymentEventPublisher;
  let seq = 0;

  beforeAll(async () => {
    const migrations = createIntegrationDataSource();
    await migrations.initialize();
    await migrations.runMigrations();
    await migrations.destroy();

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
    publisher = app.get<PaymentEventPublisher>(PAYMENT_EVENT_PUBLISHER);
  });

  afterAll(async () => {
    delete process.env.SMS_PROVIDER_MODE;
    await app.close();
  });

  beforeEach(async () => {
    delete process.env.SMS_PROVIDER_MODE;
    await dataSource.query(
      'TRUNCATE TABLE "notifications", "reconciliation_payment_snapshots", "reconciliation_differences", "reconciliation_runs", "payments", "audit_logs", "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );
  });

  async function createUser(role: string) {
    seq += 1;
    const email = `plat-${role.toLowerCase()}-${seq}-${Date.now()}@example.com`;
    const password = 'strong-test-password';
    const user = await dataSource.getRepository(User).save({
      fullName: `${role} ${seq}`,
      email,
      phone: `0101234${String(seq).padStart(4, '0')}`,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      role,
      verificationLevel: 'BASIC',
    });
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return { userId: user.userId, token: res.body.accessToken as string };
  }

  function payment(
    customerId: string,
    reference: string,
    status: PaymentStatus,
    amount = '100.00',
  ): Payment {
    return Object.assign(new Payment(), {
      paymentReference: reference,
      customerId,
      agentId: null,
      billerCode: 'ELECTROCO',
      serviceCode: 'ELECTRICITY',
      accountReference: 'meter-1',
      billerTransactionId: null,
      amount,
      feeAmount: '2.50',
      totalAmount: '102.50',
      status,
      failureCode: null,
      failureMessage:
        status === PaymentStatus.FAILED ? 'Biller rejected' : null,
    });
  }

  const notificationRows = (reference: string) =>
    dataSource.query(
      `SELECT channel, status, attempts, last_error FROM notifications
       WHERE payment_reference = $1 ORDER BY channel`,
      [reference],
    ) as Promise<
      Array<{
        channel: string;
        status: string;
        attempts: number;
        last_error: string | null;
      }>
    >;

  it('a completed payment event sends SMS, e-mail and push once, even if the event is redelivered', async () => {
    const customer = await createUser('CUSTOMER');
    const event = {
      type: 'PaymentCompleted' as const,
      payment: payment(customer.userId, 'PAY-OK', PaymentStatus.COMPLETED),
    };

    await publisher.publish(event);
    await publisher.publish(event);

    const rows = await notificationRows('PAY-OK');
    expect(rows.map((r) => [r.channel, r.status, r.attempts])).toEqual([
      ['EMAIL', 'SENT', 1],
      ['PUSH', 'SENT', 1],
      ['SMS', 'SENT', 1],
    ]);
  });

  // Hard case #5, against a real database.
  it('hard case #5: a dead SMS provider is retried 3 times then UNDELIVERED, other channels still sent', async () => {
    process.env.SMS_PROVIDER_MODE = 'down';
    const customer = await createUser('CUSTOMER');

    await expect(
      publisher.publish({
        type: 'PaymentCompleted',
        payment: payment(customer.userId, 'PAY-SMS', PaymentStatus.COMPLETED),
      }),
    ).resolves.toBeUndefined();

    const rows = await notificationRows('PAY-SMS');
    const sms = rows.find((r) => r.channel === 'SMS')!;
    expect(sms).toMatchObject({ status: 'UNDELIVERED', attempts: 3 });
    expect(sms.last_error).toContain('SMS provider unavailable');
    expect(
      rows.filter((r) => r.channel !== 'SMS').map((r) => r.status),
    ).toEqual(['SENT', 'SENT']);
  });

  // Hard case #7, against a real database.
  it('hard case #7: a settlement row PAID for a payment we have as FAILED appears in the report and is audited', async () => {
    const customer = await createUser('CUSTOMER');
    const support = await createUser('SUPPORT');
    await publisher.publish({
      type: 'PaymentFailed',
      payment: payment(customer.userId, 'PAY-7', PaymentStatus.FAILED, '80.00'),
    });
    await publisher.publish({
      type: 'PaymentCompleted',
      payment: payment(
        customer.userId,
        'PAY-8',
        PaymentStatus.COMPLETED,
        '50.00',
      ),
    });

    const upload = await request(app.getHttpServer())
      .post('/reconciliation/upload')
      .set('Authorization', `Bearer ${support.token}`)
      .send({
        billerCode: 'electroco',
        fileName: 'settlement-2026-12-13.csv',
        csv: [
          'payment_reference,biller_transaction_id,amount,status',
          'PAY-7,TX-7,80.00,PAID',
          'PAY-8,TX-8,50.00,PAID',
          'PAY-GHOST,TX-9,10.00,PAID',
        ].join('\n'),
      })
      .expect(201);

    expect(upload.body).toMatchObject({
      billerCode: 'ELECTROCO',
      totalRows: 3,
      matchedRows: 1,
      differenceCount: 2,
    });
    expect(
      (upload.body.differences as Array<{ type: string }>).map((d) => d.type),
    ).toEqual(['FAILED_HERE_PAID_AT_BILLER', 'MISSING_IN_OUR_SYSTEM']);

    const stored = await request(app.getHttpServer())
      .get(`/reconciliation/runs/${upload.body.id as string}`)
      .set('Authorization', `Bearer ${support.token}`)
      .expect(200);
    expect(stored.body.differences[0]).toMatchObject({
      paymentReference: 'PAY-7',
      ourStatus: 'FAILED',
      billerStatus: 'PAID',
      flaggedForSupport: true,
    });

    const audit = (await dataSource.query(
      `SELECT actor_user_id FROM audit_logs WHERE action = 'RECONCILIATION_RUN'`,
    )) as Array<{ actor_user_id: string }>;
    expect(audit).toEqual([{ actor_user_id: support.userId }]);
  });

  it('a late, older event cannot overwrite a newer payment state in the snapshot', async () => {
    const customer = await createUser('CUSTOMER');
    await dataSource.query(
      `INSERT INTO reconciliation_payment_snapshots
         (payment_reference, biller_code, amount, status, last_event_type, last_event_at)
       VALUES ('PAY-ORD', 'ELECTROCO', 10.00, 'COMPLETED', 'PaymentCompleted', now() + interval '1 hour')`,
    );

    await publisher.publish({
      type: 'PaymentUnknown',
      payment: payment(
        customer.userId,
        'PAY-ORD',
        PaymentStatus.UNKNOWN,
        '10.00',
      ),
    });

    const rows = (await dataSource.query(
      `SELECT status FROM reconciliation_payment_snapshots WHERE payment_reference = 'PAY-ORD'`,
    )) as Array<{ status: string }>;
    expect(rows).toEqual([{ status: 'COMPLETED' }]);
  });

  it('support blocks and unblocks an account with an audit trail; customers are refused', async () => {
    const customer = await createUser('CUSTOMER');
    const support = await createUser('SUPPORT');

    await request(app.getHttpServer())
      .post(`/support/accounts/${customer.userId}/block`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ reason: 'trying to block myself' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/support/accounts/${customer.userId}/block`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ reason: 'Suspected account takeover' })
      .expect(200)
      .expect((res) => {
        expect(res.body.accountStatus).toBe('BLOCKED');
      });

    await request(app.getHttpServer())
      .post(`/support/accounts/${customer.userId}/block`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ reason: 'again' })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/support/accounts/${customer.userId}/unblock`)
      .set('Authorization', `Bearer ${support.token}`)
      .send({ reason: 'Identity confirmed' })
      .expect(200)
      .expect((res) => {
        expect(res.body.accountStatus).toBe('ACTIVE');
      });

    const audit = (await dataSource.query(
      `SELECT action, actor_user_id, reason FROM audit_logs
       WHERE entity_type = 'user' AND entity_id = $1 ORDER BY id`,
      [customer.userId],
    )) as Array<{ action: string; actor_user_id: string; reason: string }>;
    expect(audit.map((a) => a.action)).toEqual([
      'ACCOUNT_BLOCKED',
      'ACCOUNT_UNBLOCKED',
    ]);
    expect(audit.every((a) => a.actor_user_id === support.userId)).toBe(true);
  });

  it('support finds a payment by reference and date, with its notifications', async () => {
    const customer = await createUser('CUSTOMER');
    const support = await createUser('SUPPORT');
    const wallet = (await dataSource.query(
      `INSERT INTO wallets (user_id) VALUES ($1) RETURNING wallet_id`,
      [customer.userId],
    )) as Array<{ wallet_id: string }>;
    await dataSource.query(
      `INSERT INTO payments (payment_reference, customer_id, wallet_id, idempotency_key, biller_code,
                             service_code, account_reference, amount, fee_amount, total_amount, status)
       VALUES ('PAY-FIND', $1, $2, 'k1', 'ELECTROCO', 'ELECTRICITY', 'm', 10, 2.5, 12.5, 'FAILED')`,
      [customer.userId, wallet[0].wallet_id],
    );
    await publisher.publish({
      type: 'PaymentFailed',
      payment: payment(customer.userId, 'PAY-FIND', PaymentStatus.FAILED),
    });

    const day = new Date().toISOString().slice(0, 10);
    const search = await request(app.getHttpServer())
      .get('/support/payments')
      .query({
        reference: 'PAY-FIND',
        from: `${day}T00:00:00Z`,
        to: `${day}T23:59:59Z`,
      })
      .set('Authorization', `Bearer ${support.token}`)
      .expect(200);
    expect(search.body).toHaveLength(1);

    const history = await request(app.getHttpServer())
      .get('/support/payments/PAY-FIND')
      .set('Authorization', `Bearer ${support.token}`)
      .expect(200);
    expect(history.body.payment.paymentReference).toBe('PAY-FIND');
    expect(history.body.notifications).toHaveLength(3);

    await request(app.getHttpServer())
      .get('/support/payments/NOPE')
      .set('Authorization', `Bearer ${support.token}`)
      .expect(404);
  });

  it('GET /health is public and reports database and broker', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      database: 'up',
      broker: 'up',
    });
  });
});
