import { AuditService } from '../audit/audit.service';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from '../audit/domain/audit.repository';
import { BalanceBucket } from './domain/balance-bucket.enum';
import { HoldStatus } from './domain/hold-status.enum';
import type {
  LedgerBalances,
  NewLedgerEntry,
} from './domain/ledger.repository';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import type {
  NewHold,
  WalletTransaction,
  WalletTransactionRunner,
} from './domain/wallet-transaction';
import type { CreateWalletData, WalletRepository } from './domain/wallet.repository';
import type { Hold } from './entities/hold.entity';
import type { LedgerEntry } from './entities/ledger-entry.entity';
import type { Wallet } from './entities/wallet.entity';
import { WalletService } from './wallet.service';

class InMemoryWalletRepo implements WalletRepository {
  private readonly wallets: Wallet[] = [];
  private nextId = 1;

  async create(data: CreateWalletData): Promise<Wallet> {
    const wallet = {
      walletId: String(this.nextId++),
      userId: data.userId,
      currency: data.currency,
      createdAt: new Date(),
    } as Wallet;
    this.wallets.push(wallet);
    return wallet;
  }

  async findById(walletId: string): Promise<Wallet | null> {
    return this.wallets.find((w) => w.walletId === walletId) ?? null;
  }

  async findByUserId(userId: string): Promise<Wallet | null> {
    return this.wallets.find((w) => w.userId === userId) ?? null;
  }
}

class InMemoryLedgerRepo {
  entries: LedgerEntry[] = [];
  private nextId = 1;

  async append(entries: NewLedgerEntry[]): Promise<LedgerEntry[]> {
    const saved = entries.map(
      (entry) =>
        ({
          entryId: String(this.nextId++),
          ...entry,
          createdAt: new Date(),
        }) as LedgerEntry,
    );
    this.entries.push(...saved);
    return saved;
  }

  async balances(walletId: string): Promise<LedgerBalances> {
    let available = 0;
    let held = 0;
    for (const e of this.entries.filter((x) => x.walletId === walletId)) {
      if (e.balanceBucket === BalanceBucket.AVAILABLE) {
        available += Number(e.amount);
      } else {
        held += Number(e.amount);
      }
    }
    return { available: available.toFixed(2), held: held.toFixed(2) };
  }
}

class InMemoryAuditRepo implements AuditRepository {
  records: AuditLogRecord[] = [];
  failNext = false;

  async insert(input: RecordAuditInput): Promise<AuditLogRecord> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('audit failure');
    }
    const record: AuditLogRecord = {
      id: String(this.records.length + 1),
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
      createdAt: new Date(),
    };
    this.records.push(record);
    return record;
  }
}

class InMemoryTxRunner implements WalletTransactionRunner {
  holds: Hold[] = [];
  private nextHoldId = 1;

  constructor(
    private readonly wallets: InMemoryWalletRepo,
    private readonly ledger: InMemoryLedgerRepo,
    private readonly auditRepo: InMemoryAuditRepo,
  ) {}

  async run<T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> {
    const holdsBackup = structuredClone(this.holds);
    const ledgerBackup = structuredClone(this.ledger.entries);
    const tx: WalletTransaction = {
      lockWallet: (id) => this.wallets.findById(id),
      balances: (id) => this.ledger.balances(id),
      createHold: async (data: NewHold) => {
        const hold = {
          holdId: String(this.nextHoldId++),
          walletId: data.walletId,
          paymentId: data.paymentId ?? null,
          amount: data.amount,
          status: data.status ?? HoldStatus.ACTIVE,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as Hold;
        this.holds.push(hold);
        return hold;
      },
      findHold: async (holdId) =>
        this.holds.find((h) => h.holdId === holdId) ?? null,
      lockHold: async (holdId) =>
        this.holds.find((h) => h.holdId === holdId) ?? null,
      updateHoldStatus: async (hold, status) => {
        hold.status = status;
        return hold;
      },
      appendLedger: (entries) => this.ledger.append(entries),
      recordAudit: (input) => this.auditRepo.insert(input),
    };
    try {
      return await work(tx);
    } catch (error) {
      this.holds = holdsBackup;
      this.ledger.entries = ledgerBackup;
      throw error;
    }
  }
}

describe('WalletService optional audit logging', () => {
  let wallets: InMemoryWalletRepo;
  let ledger: InMemoryLedgerRepo;
  let auditRepo: InMemoryAuditRepo;
  let txRunner: InMemoryTxRunner;
  let service: WalletService;

  beforeEach(() => {
    wallets = new InMemoryWalletRepo();
    ledger = new InMemoryLedgerRepo();
    auditRepo = new InMemoryAuditRepo();
    txRunner = new InMemoryTxRunner(wallets, ledger, auditRepo);
    service = new WalletService(
      wallets,
      ledger as never,
      txRunner,
      new AuditService(auditRepo),
    );
  });

  it('writes zero audit records when audit context is omitted (backward compatible)', async () => {
    const wallet = await wallets.create({ userId: '1', currency: 'EGP' });
    await service.credit(wallet.walletId, '100.00', {
      entryType: LedgerEntryType.TOPUP,
      topupId: '10',
    });
    const hold = await service.hold(wallet.walletId, '25.00', '20');
    await service.release(hold.holdId);

    expect(auditRepo.records).toHaveLength(0);
  });

  it('records audit entries for credit, hold, release, charge and postEntry when audit context is provided', async () => {
    const wallet = await wallets.create({ userId: '1', currency: 'EGP' });

    await service.credit(
      wallet.walletId,
      '100.00',
      { entryType: LedgerEntryType.TOPUP, topupId: '10' },
      { actorUserId: '1', reason: 'Card top-up' },
    );
    const hold1 = await service.hold(wallet.walletId, '30.00', '20', {
      actorUserId: '1',
      reason: 'Pay bill',
    });
    await service.charge(hold1.holdId, {
      actorUserId: null,
      reason: 'Biller confirmed',
    });

    const hold2 = await service.hold(wallet.walletId, '20.00', '21', {
      actorUserId: '1',
      reason: 'Pay bill 2',
    });
    await service.release(hold2.holdId, {
      actorUserId: null,
      reason: 'Biller failed',
    });

    await service.postEntry(
      {
        walletId: wallet.walletId,
        entryType: LedgerEntryType.FEE_INCOME,
        balanceBucket: BalanceBucket.AVAILABLE,
        amount: '2.50',
      },
      { actorUserId: '99', reason: 'Manual fee adjustment' },
    );

    expect(auditRepo.records.map((r) => r.action)).toEqual([
      'WALLET_CREDIT',
      'WALLET_HOLD',
      'WALLET_CHARGE',
      'WALLET_HOLD',
      'WALLET_RELEASE',
      'WALLET_ENTRY',
    ]);
    expect(auditRepo.records[0]).toMatchObject({
      actorUserId: '1',
      entityType: 'ledger_entry',
      reason: 'Card top-up',
    });
    expect(auditRepo.records[2]).toMatchObject({
      actorUserId: null,
      entityType: 'hold',
      entityId: hold1.holdId,
      before: { status: HoldStatus.ACTIVE },
      after: { status: HoldStatus.CHARGED },
    });
  });

  it('rolls back wallet movement when audit insert fails in the same transaction', async () => {
    const wallet = await wallets.create({ userId: '1', currency: 'EGP' });
    await service.credit(wallet.walletId, '50.00', {
      entryType: LedgerEntryType.TOPUP,
      topupId: '1',
    });

    auditRepo.failNext = true;

    await expect(
      service.hold(wallet.walletId, '20.00', '2', {
        actorUserId: '1',
        reason: 'Pay bill',
      }),
    ).rejects.toThrow('audit failure');

    expect(txRunner.holds).toHaveLength(0);
    await expect(service.getBalance(wallet.walletId)).resolves.toMatchObject({
      available: '50.00',
      held: '0.00',
    });
  });
});
