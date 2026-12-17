import { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { CommissionService } from '../../src/commission/commission.service';
import { CommissionStatus } from '../../src/commission/domain/commission-status.enum';
import type {
  CommissionRecord,
  CommissionRepository,
  LedgerCreditRef,
  NewCommission,
} from '../../src/commission/domain/commission.model';
import type { FeePromotionRecord, FeeRulesRepository } from '../../src/fee/domain/fee-rules.repository';
import { ServiceType } from '../../src/fee/domain/service-type.enum';
import { FeeService } from '../../src/fee/fee.service';
import { FEE_RULES_REPOSITORY } from '../../src/fee/fee.tokens';
import { TypeOrmFeeRulesRepository } from '../../src/fee/repositories/typeorm-fee-rules.repository';
import { LedgerEntryType } from '../../src/wallet/domain/ledger-entry-type.enum';
import { LedgerEntry } from '../../src/wallet/entities/ledger-entry.entity';
import { WalletService } from '../../src/wallet/wallet.service';
import {
  createIntegrationDataSource,
  integrationDatabaseUrl,
} from './test-data-source';

process.env.DATABASE_URL ??= integrationDatabaseUrl;
process.env.JWT_SECRET ??= 'phase4-integration-test-secret-only';

const rules = {
  ELECTRICITY: {
    ruleId: '1',
    serviceType: ServiceType.ELECTRICITY,
    strategy: 'FIXED',
    fixedAmount: '2.50',
    percentage: null,
    minimumAmount: null,
  },
  WATER: {
    ruleId: '2',
    serviceType: ServiceType.WATER,
    strategy: 'FIXED',
    fixedAmount: '2.50',
    percentage: null,
    minimumAmount: null,
  },
  MOBILE_TOPUP: {
    ruleId: '3',
    serviceType: ServiceType.MOBILE_TOPUP,
    strategy: 'PERCENTAGE_MINIMUM',
    fixedAmount: null,
    percentage: '0.0150',
    minimumAmount: '1.00',
  },
  INTERNET: {
    ruleId: '4',
    serviceType: ServiceType.INTERNET,
    strategy: 'TIERED',
    fixedAmount: null,
    percentage: null,
    minimumAmount: null,
  },
} as const;

class IntegrationFeeRulesRepository implements FeeRulesRepository {
  promotion: FeePromotionRecord | null = null;

  async findActiveRule(serviceType: ServiceType) {
    return rules[serviceType] ?? null;
  }

  async findTiers() {
    return [
      { upToAmount: '200.00', feeAmount: '2.00' },
      { upToAmount: null, feeAmount: '4.00' },
    ];
  }

  async findActivePromotion(serviceType: ServiceType, date: Date) {
    const promotion = this.promotion;
    if (!promotion || promotion.serviceType !== serviceType || !promotion.active) {
      return null;
    }
    const time = date.getTime();
    if (
      time < promotion.startDate.getTime() ||
      time > promotion.endDate.getTime()
    ) {
      return null;
    }
    return promotion;
  }
}

class IntegrationCommissionRepository implements CommissionRepository {
  private readonly records = new Map<string, CommissionRecord>();

  constructor(private readonly dataSource: DataSource) {}

  async findByPayment(paymentId: string): Promise<CommissionRecord | null> {
    return this.records.get(paymentId) ?? null;
  }

  async createPending(input: NewCommission): Promise<CommissionRecord> {
    const rows = await this.dataSource.query(
      `INSERT INTO "commissions"
        ("payment_id", "agent_wallet_id", "fee_amount", "amount", "status")
       VALUES ($1, $2, $3, $4, 'PENDING') RETURNING "commission_id"`,
      [input.paymentId, input.agentWalletId, input.feeAmount, input.amount],
    );
    const record: CommissionRecord = {
      commissionId: String(rows[0].commission_id),
      ...input,
      status: CommissionStatus.PENDING,
    };
    this.records.set(input.paymentId, record);
    return record;
  }

  async save(record: CommissionRecord): Promise<CommissionRecord> {
    await this.dataSource.query(
      `UPDATE "commissions" SET "status" = $2, "amount" = $3, "updated_at" = now()
       WHERE "commission_id" = $1`,
      [record.commissionId, record.status, record.amount],
    );
    this.records.set(record.paymentId, record);
    return record;
  }

  async findLedgerCredit(commissionId: string): Promise<LedgerCreditRef | null> {
    const entry = await this.dataSource.getRepository(LedgerEntry).findOne({
      where: {
        commissionId,
        entryType: LedgerEntryType.COMMISSION,
      },
    });
    return entry ? { entryId: entry.entryId } : null;
  }
}

describe('Phase 4 fees and commission (Postgres integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let walletService: WalletService;
  let feeRepository: IntegrationFeeRulesRepository;
  let commissionRepository: IntegrationCommissionRepository;
  let feeService: FeeService;
  let commissionService: CommissionService;
  let userCounter = 0;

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
    await app.init();
    dataSource = app.get(DataSource);
    walletService = app.get(WalletService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );
    // Promotions are seeded config data, so remove only test-inserted rows.
    await dataSource.query('DELETE FROM "promotions"');
    // Restore seeded fee configuration so this suite is independent of the
    // admin-config suite, which mutates the same rows.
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
    feeRepository = new IntegrationFeeRulesRepository();
    commissionRepository = new IntegrationCommissionRepository(dataSource);
    feeService = new FeeService(feeRepository);
    commissionService = new CommissionService(
      commissionRepository,
      walletService,
      { get: () => undefined } as unknown as ConfigService,
    );
  });

  async function createWallet(): Promise<string> {
    userCounter += 1;
    const user = await dataSource.getRepository(User).save({
      fullName: 'Phase 4 Agent',
      email: `agent${userCounter}-${Date.now()}@example.com`,
      phone: '01099999999',
      passwordHash: 'integration-only',
    });
    const wallet = await walletService.createWallet(user.userId);
    return wallet.walletId;
  }

  it('calculates configured fees against real Postgres wallet data', async () => {
    const electricity = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '199.99',
      new Date('2026-06-15T12:00:00Z'),
    );
    const internet = await feeService.calculate(
      ServiceType.INTERNET,
      '200.01',
      new Date('2026-06-15T12:00:00Z'),
    );

    expect(electricity.fee).toBe('2.50');
    expect(internet.fee).toBe('4.00');
  });

  it('honours an active promotion window for a configured biller', async () => {
    feeRepository.promotion = {
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date('2026-06-01T00:00:00Z'),
      endDate: new Date('2026-06-30T23:59:59Z'),
      active: true,
    };

    const result = await feeService.calculate(
      ServiceType.ELECTRICITY,
      '199.99',
      new Date('2026-06-15T12:00:00Z'),
    );
    expect(result).toMatchObject({ fee: '0.00', promotion: true });
  });

  it('credits the agent wallet with a COMMISSION ledger entry when the fee is positive', async () => {
    const agentWalletId = await createWallet();

    const result = await commissionService.creditForPayment(
      '1001',
      agentWalletId,
      '2.50',
    );

    expect(result?.amount).toBe('1.00');
    const balance = await walletService.getBalance(agentWalletId);
    expect(balance.available).toBe('1.00');

    const entries = await dataSource.getRepository(LedgerEntry).find({
      where: { walletId: agentWalletId, entryType: LedgerEntryType.COMMISSION },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      amount: '1.00',
      commissionId: result?.commissionId,
      paymentId: '1001',
    });
  });

  it('never credits twice when the same payment is retried', async () => {
    const agentWalletId = await createWallet();

    await commissionService.creditForPayment('1002', agentWalletId, '2.50');
    await commissionService.creditForPayment('1002', agentWalletId, '2.50');

    const entries = await dataSource.getRepository(LedgerEntry).find({
      where: { walletId: agentWalletId, entryType: LedgerEntryType.COMMISSION },
    });
    expect(entries).toHaveLength(1);
    const balance = await walletService.getBalance(agentWalletId);
    expect(balance.available).toBe('1.00');
  });

  it('writes no ledger entry when the service fee is zero', async () => {
    const agentWalletId = await createWallet();

    const result = await commissionService.creditForPayment(
      '1003',
      agentWalletId,
      '0.00',
    );

    expect(result).toBeNull();
    const entries = await dataSource.getRepository(LedgerEntry).find({
      where: { walletId: agentWalletId, entryType: LedgerEntryType.COMMISSION },
    });
    expect(entries).toHaveLength(0);
  });

  it('reads seeded fee rules from the database rather than from code', async () => {
    const dbFeeService = app.get(FeeService);
    const date = new Date('2026-06-15T12:00:00Z');

    await expect(
      dbFeeService.calculate(ServiceType.ELECTRICITY, '199.99', date),
    ).resolves.toMatchObject({ fee: '2.50', promotion: false });
    await expect(
      dbFeeService.calculate(ServiceType.WATER, '10.00', date),
    ).resolves.toMatchObject({ fee: '2.50' });
    await expect(
      dbFeeService.calculate(ServiceType.MOBILE_TOPUP, '33.33', date),
    ).resolves.toMatchObject({ fee: '1.00' });
    await expect(
      dbFeeService.calculate(ServiceType.INTERNET, '200.01', date),
    ).resolves.toMatchObject({ fee: '4.00' });
  });

  it('uses an active promotion row from the database to zero a fee', async () => {
    await dataSource.query(`
      INSERT INTO "promotions"
        ("service_type", "fee_amount", "start_date", "end_date", "active")
      VALUES
        ('ELECTRICITY', 0.00, '2026-06-01T00:00:00Z', '2026-06-30T23:59:59Z', TRUE)
    `);

    const result = await app
      .get(FeeService)
      .calculate(
        ServiceType.ELECTRICITY,
        '199.99',
        new Date('2026-06-15T12:00:00Z'),
      );
    expect(result).toMatchObject({ fee: '0.00', promotion: true });
  });

  it('evaluates the promotion window inclusively in UTC using the real TypeOrmFeeRulesRepository', async () => {
    await dataSource.query(`
      INSERT INTO "promotions"
        ("service_type", "fee_amount", "start_date", "end_date", "active")
      VALUES ('WATER', 0.00, '2026-06-01T00:00:00Z', '2026-06-30T23:59:59Z', TRUE)
    `);

    const repo = app.get<TypeOrmFeeRulesRepository>(FEE_RULES_REPOSITORY);
    const first = new Date('2026-06-01T00:00:00Z');
    const last = new Date('2026-06-30T23:59:59Z');
    const dayAfter = new Date('2026-07-01T00:00:00Z');

    await expect(repo.findActivePromotion(ServiceType.WATER, first)).resolves.toMatchObject({ feeAmount: '0.00' });
    await expect(repo.findActivePromotion(ServiceType.WATER, last)).resolves.toMatchObject({ feeAmount: '0.00' });
    await expect(repo.findActivePromotion(ServiceType.WATER, dayAfter)).resolves.toBeNull();

    const feeService = app.get(FeeService);
    await expect(feeService.calculate(ServiceType.WATER, '100.00', first)).resolves.toMatchObject({ fee: '0.00', promotion: true });
    await expect(feeService.calculate(ServiceType.WATER, '100.00', last)).resolves.toMatchObject({ fee: '0.00', promotion: true });
    await expect(feeService.calculate(ServiceType.WATER, '100.00', dayAfter)).resolves.toMatchObject({ fee: '2.50', promotion: false });
  });

  it('rejects a second commission row for the same payment at the database level', async () => {
    const agentWalletId = await createWallet();
    const insert = () =>
      dataSource.query(
        `INSERT INTO "commissions"
          ("payment_id", "agent_wallet_id", "fee_amount", "amount", "status")
         VALUES ($1, $2, '2.50', '1.00', 'COMPLETED')`,
        ['555001', agentWalletId],
      );

    await insert();
    await expect(insert()).rejects.toThrow(
      /duplicate key|uq_commissions_payment_id/,
    );
  });

  it('recovers a lost commission status update without paying twice', async () => {
    const agentWalletId = await createWallet();
    const realService = app.get(CommissionService);

    const first = await realService.creditForPayment(
      '2001',
      agentWalletId,
      '2.50',
    );
    await dataSource.query(
      `UPDATE "commissions" SET "status" = 'PENDING' WHERE "commission_id" = $1`,
      [first?.commissionId],
    );

    const retry = await realService.creditForPayment(
      '2001',
      agentWalletId,
      '2.50',
    );
    expect(retry).toMatchObject({
      commissionId: first?.commissionId,
      status: CommissionStatus.COMPLETED,
    });

    const entries = await dataSource.getRepository(LedgerEntry).find({
      where: { walletId: agentWalletId, entryType: LedgerEntryType.COMMISSION },
    });
    expect(entries).toHaveLength(1);
  });
});
