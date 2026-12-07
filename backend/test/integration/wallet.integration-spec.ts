import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '../../src/accounts/entities/user.entity';
import { BalanceBucket } from '../../src/wallet/domain/balance-bucket.enum';
import { HoldStatus } from '../../src/wallet/domain/hold-status.enum';
import { LedgerEntryType } from '../../src/wallet/domain/ledger-entry-type.enum';
import { Hold } from '../../src/wallet/entities/hold.entity';
import { LedgerEntry } from '../../src/wallet/entities/ledger-entry.entity';
import { Wallet } from '../../src/wallet/entities/wallet.entity';
import { TypeOrmLedgerRepository } from '../../src/wallet/repositories/typeorm-ledger.repository';
import { TypeOrmWalletRepository } from '../../src/wallet/repositories/typeorm-wallet.repository';
import { TypeOrmWalletTransactionRunner } from '../../src/wallet/repositories/typeorm-wallet-transaction.runner';
import { WalletService } from '../../src/wallet/wallet.service';
import { createIntegrationDataSource } from './test-data-source';

describe('WalletService (Postgres integration)', () => {
  let dataSource: DataSource;
  let service: WalletService;
  let walletId: string;
  let userCounter = 0;

  beforeAll(async () => {
    dataSource = createIntegrationDataSource();
    await dataSource.initialize();
    await dataSource.runMigrations();

    const wallets = new TypeOrmWalletRepository(
      dataSource.getRepository(Wallet),
    );
    const ledger = new TypeOrmLedgerRepository(
      dataSource.getRepository(LedgerEntry),
      dataSource,
    );
    const transactions = new TypeOrmWalletTransactionRunner(dataSource);

    service = new WalletService(wallets, ledger, transactions);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE TABLE "ledger_entries", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );

    const user = await dataSource.getRepository(User).save({
      fullName: 'Integration User',
      email: `integration-${++userCounter}@example.com`,
      phone: '01000000000',
      passwordHash: 'x',
    });
    const wallet = await service.createWallet(user.userId);
    walletId = wallet.walletId;
  });

  async function fund(amount: string): Promise<void> {
    await service.credit(walletId, amount, {
      entryType: LedgerEntryType.TOPUP,
      topupId: '1',
    });
  }

  it('credits available balance and records one ledger entry', async () => {
    await fund('25.50');

    await expect(service.getBalance(walletId)).resolves.toEqual({
      available: '25.50',
      held: '0.00',
      total: '25.50',
    });

    const entries = await dataSource
      .getRepository(LedgerEntry)
      .find({ where: { walletId } });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.entryType).toBe(LedgerEntryType.TOPUP);
    expect(entries[0]?.balanceBucket).toBe(BalanceBucket.AVAILABLE);
    expect(entries[0]?.amount).toBe('25.50');
  });

  it('holds money as two ledger entries and one ACTIVE hold', async () => {
    await fund('100.00');

    const hold = await service.hold(walletId, '40.00', 'p1');

    expect(hold.status).toBe(HoldStatus.ACTIVE);
    expect(hold.amount).toBe('40.00');
    expect(hold.paymentId).toBe('p1');

    await expect(service.getBalance(walletId)).resolves.toEqual({
      available: '60.00',
      held: '40.00',
      total: '100.00',
    });

    const entries = await dataSource.getRepository(LedgerEntry).find({
      where: { walletId },
      order: { entryId: 'ASC' },
    });
    expect(entries).toHaveLength(3);
    const holdEntries = entries.filter((entry) => entry.holdId === hold.holdId);
    expect(holdEntries).toHaveLength(2);
    expect(
      holdEntries.map((entry) => [entry.balanceBucket, entry.amount]),
    ).toEqual(
      expect.arrayContaining([
        [BalanceBucket.AVAILABLE, '-40.00'],
        [BalanceBucket.HELD, '40.00'],
      ]),
    );
  });

  it('rejects a hold when available balance is insufficient', async () => {
    await fund('50.00');

    await expect(
      service.hold(walletId, '80.00', 'p1'),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(service.getBalance(walletId)).resolves.toEqual({
      available: '50.00',
      held: '0.00',
      total: '50.00',
    });
    expect(await dataSource.getRepository(Hold).count()).toBe(0);
    expect(await dataSource.getRepository(LedgerEntry).count()).toBe(1);
  });

  it('releases a hold exactly once', async () => {
    await fund('100.00');
    const hold = await service.hold(walletId, '40.00', 'p1');

    const released = await service.release(hold.holdId);

    expect(released.status).toBe(HoldStatus.RELEASED);
    await expect(service.getBalance(walletId)).resolves.toEqual({
      available: '100.00',
      held: '0.00',
      total: '100.00',
    });

    const entriesAfterFirst = await dataSource
      .getRepository(LedgerEntry)
      .count();
    expect(entriesAfterFirst).toBe(5);

    await expect(service.release(hold.holdId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await dataSource.getRepository(LedgerEntry).count()).toBe(
      entriesAfterFirst,
    );
  });

  it('charges a hold exactly once', async () => {
    await fund('100.00');
    const hold = await service.hold(walletId, '40.00', 'p1');

    const charged = await service.charge(hold.holdId);

    expect(charged.status).toBe(HoldStatus.CHARGED);
    await expect(service.getBalance(walletId)).resolves.toEqual({
      available: '60.00',
      held: '0.00',
      total: '60.00',
    });

    const entriesAfterFirst = await dataSource
      .getRepository(LedgerEntry)
      .count();
    expect(entriesAfterFirst).toBe(4);

    await expect(service.charge(hold.holdId)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await dataSource.getRepository(LedgerEntry).count()).toBe(
      entriesAfterFirst,
    );
  });

  it('allows exactly one of two concurrent holds when only one is affordable', async () => {
    await fund('100.00');

    const results = await Promise.allSettled([
      service.hold(walletId, '80.00', 'p1'),
      service.hold(walletId, '80.00', 'p2'),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictException,
    );

    await expect(service.getBalance(walletId)).resolves.toEqual({
      available: '20.00',
      held: '80.00',
      total: '100.00',
    });
    expect(
      await dataSource
        .getRepository(Hold)
        .count({ where: { status: HoldStatus.ACTIVE } }),
    ).toBe(1);
    expect(await dataSource.getRepository(LedgerEntry).count()).toBe(3);
  });

  it('blocks ledger UPDATE and DELETE but allows TRUNCATE', async () => {
    await fund('10.00');

    await expect(
      dataSource.query('UPDATE "ledger_entries" SET "amount" = 5'),
    ).rejects.toThrow(/append-only/);
    await expect(dataSource.query('DELETE FROM "ledger_entries"')).rejects.toThrow(
      /append-only/,
    );

    await dataSource.query(
      'TRUNCATE TABLE "ledger_entries", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );
    expect(await dataSource.getRepository(LedgerEntry).count()).toBe(0);
  });
});
