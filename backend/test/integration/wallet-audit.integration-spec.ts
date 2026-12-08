import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { LedgerEntryType } from '../../src/wallet/domain/ledger-entry-type.enum';
import { WalletService } from '../../src/wallet/wallet.service';
import {
  createIntegrationDataSource,
  integrationDatabaseUrl,
} from './test-data-source';

process.env.DATABASE_URL ??= integrationDatabaseUrl;
process.env.JWT_SECRET ??= 'wallet-audit-integration-secret';

describe('Wallet optional audit logging (Postgres integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let walletService: WalletService;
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
    await app.init();

    dataSource = app.get(DataSource);
    walletService = app.get(WalletService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE "audit_logs", "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );
  });

  async function createCustomerWallet(): Promise<{
    userId: string;
    walletId: string;
  }> {
    userSeq += 1;
    const user = await dataSource.getRepository(User).save({
      fullName: 'Wallet Audit Customer',
      email: `wa-${userSeq}-${Date.now()}@example.com`,
      phone: '01012345678',
      passwordHash: 'integration-only',
      role: 'CUSTOMER',
      verificationLevel: 'BASIC',
    });
    const wallet = await walletService.createWallet(user.userId);
    return { userId: user.userId, walletId: wallet.walletId };
  }

  it('writes an audit_logs row in the same Postgres transaction when audit context is provided', async () => {
    const { userId, walletId } = await createCustomerWallet();

    await walletService.credit(
      walletId,
      '100.00',
      { entryType: LedgerEntryType.FEE_INCOME, paymentId: '501' },
      { actorUserId: userId, reason: 'Manual credit' },
    );

    const hold = await walletService.hold(walletId, '40.00', '502', {
      actorUserId: userId,
      reason: 'Payment hold',
    });
    await walletService.charge(hold.holdId, {
      actorUserId: null,
      reason: 'Payment completed',
    });

    const rows = (await dataSource.query(
      `SELECT "actor_user_id", "action", "entity_type", "entity_id", "reason"
       FROM "audit_logs"
       ORDER BY "id" ASC`,
    )) as Array<{
      actor_user_id: string | null;
      action: string;
      entity_type: string;
      entity_id: string;
      reason: string | null;
    }>;

    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.action)).toEqual([
      'WALLET_CREDIT',
      'WALLET_HOLD',
      'WALLET_CHARGE',
    ]);
    expect(rows[0]).toMatchObject({
      actor_user_id: userId,
      entity_type: 'ledger_entry',
      reason: 'Manual credit',
    });
    expect(rows[2]).toMatchObject({
      actor_user_id: null,
      entity_type: 'hold',
      entity_id: hold.holdId,
      reason: 'Payment completed',
    });
  });

  it('keeps backward compatibility with no audit_logs row when audit context is omitted', async () => {
    const { walletId } = await createCustomerWallet();

    await walletService.credit(walletId, '50.00', {
      entryType: LedgerEntryType.FEE_INCOME,
      paymentId: '601',
    });

    const rows = (await dataSource.query(
      `SELECT "id" FROM "audit_logs"`,
    )) as Array<{ id: string }>;
    expect(rows).toHaveLength(0);
  });
});
