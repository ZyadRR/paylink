import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { BalanceBucket } from './domain/balance-bucket.enum';
import { HoldStatus } from './domain/hold-status.enum';
import type {
  LedgerBalances,
  LedgerRepository,
  NewLedgerEntry,
} from './domain/ledger.repository';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import type {
  NewHold,
  WalletTransaction,
  WalletTransactionRunner,
} from './domain/wallet-transaction';
import type {
  CreateWalletData,
  WalletRepository,
} from './domain/wallet.repository';
import type { Hold } from './entities/hold.entity';
import type { LedgerEntry } from './entities/ledger-entry.entity';
import type { Wallet } from './entities/wallet.entity';
import { WalletService } from './wallet.service';

class InMemoryWalletRepository implements WalletRepository {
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
    return this.wallets.find((wallet) => wallet.walletId === walletId) ?? null;
  }

  async findByUserId(userId: string): Promise<Wallet | null> {
    return this.wallets.find((wallet) => wallet.userId === userId) ?? null;
  }
}

class InMemoryLedgerRepository implements LedgerRepository {
  readonly entries: LedgerEntry[] = [];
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
    let available = new Decimal(0);
    let held = new Decimal(0);

    for (const entry of this.entries.filter(
      (entry) => entry.walletId === walletId,
    )) {
      if (entry.balanceBucket === BalanceBucket.AVAILABLE) {
        available = available.plus(entry.amount);
      } else {
        held = held.plus(entry.amount);
      }
    }

    return {
      available: available.toFixed(2),
      held: held.toFixed(2),
    };
  }

  async sum(walletId: string, bucket: BalanceBucket): Promise<string> {
    return this.entries
      .filter(
        (entry) =>
          entry.walletId === walletId && entry.balanceBucket === bucket,
      )
      .reduce((total, entry) => total.plus(entry.amount), new Decimal(0))
      .toFixed(2);
  }

  async list(walletId: string): Promise<LedgerEntry[]> {
    return this.entries.filter((entry) => entry.walletId === walletId);
  }
}

class FakeWalletTransaction implements WalletTransaction {
  wallet: Wallet | null = null;
  balanceSnapshot: LedgerBalances = { available: '0.00', held: '0.00' };
  hold: Hold | null = null;

  readonly lockWallet = jest.fn(async () => this.wallet);
  readonly balances = jest.fn(async () => this.balanceSnapshot);
  readonly createHold = jest.fn(
    async (data: NewHold) =>
      ({
        holdId: '1',
        walletId: data.walletId,
        paymentId: data.paymentId ?? null,
        amount: data.amount,
        status: data.status ?? HoldStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      }) as Hold,
  );
  readonly findHold = jest.fn(async () => this.hold);
  readonly lockHold = jest.fn(async () => this.hold);
  readonly updateHoldStatus = jest.fn(
    async (hold: Hold, status: HoldStatus) =>
      Object.assign({}, hold, { status, updatedAt: new Date() }) as Hold,
  );
  readonly appendLedger = jest.fn(async (entries: NewLedgerEntry[]) =>
    entries.map(
      (entry, index) =>
        ({
          entryId: String(index + 1),
          ...entry,
          createdAt: new Date(),
        }) as LedgerEntry,
    ),
  );
}

class FakeWalletTransactionRunner implements WalletTransactionRunner {
  readonly tx = new FakeWalletTransaction();

  run<T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> {
    return work(this.tx);
  }
}

function makeHold(overrides: Partial<Hold> = {}): Hold {
  return {
    holdId: '1',
    walletId: '1',
    paymentId: 'p1',
    amount: '40.00',
    status: HoldStatus.ACTIVE,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Hold;
}

describe('WalletService', () => {
  let wallets: InMemoryWalletRepository;
  let ledger: InMemoryLedgerRepository;
  let transactions: FakeWalletTransactionRunner;
  let service: WalletService;

  beforeEach(() => {
    wallets = new InMemoryWalletRepository();
    ledger = new InMemoryLedgerRepository();
    transactions = new FakeWalletTransactionRunner();
    service = new WalletService(wallets, ledger, transactions);
  });

  describe('createWallet', () => {
    it('creates a wallet with EGP as the default currency', async () => {
      const wallet = await service.createWallet('7');

      expect(wallet.userId).toBe('7');
      expect(wallet.currency).toBe('EGP');
      expect(wallet.walletId).toBe('1');
    });

    it('rejects a missing user id', async () => {
      await expect(service.createWallet('   ')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects an invalid currency code', async () => {
      await expect(service.createWallet('7', 'EG')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects a second wallet for the same user', async () => {
      await service.createWallet('7');

      await expect(service.createWallet('7')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('getBalance', () => {
    it('rejects an unknown wallet', async () => {
      await expect(service.getBalance('404')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('returns zero for a wallet with no ledger entries', async () => {
      const wallet = await service.createWallet('7');

      await expect(service.getBalance(wallet.walletId)).resolves.toEqual({
        available: '0.00',
        held: '0.00',
        total: '0.00',
      });
    });

    it('computes available and held balances from the ledger entries', async () => {
      const wallet = await service.createWallet('7');

      await ledger.append([
        {
          walletId: wallet.walletId,
          entryType: LedgerEntryType.TOPUP,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '100.00',
        },
        {
          walletId: wallet.walletId,
          entryType: LedgerEntryType.CHARGE,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '-20.50',
        },
        {
          walletId: wallet.walletId,
          entryType: LedgerEntryType.HOLD,
          balanceBucket: BalanceBucket.HELD,
          amount: '30.00',
        },
      ]);

      await expect(service.getBalance(wallet.walletId)).resolves.toEqual({
        available: '79.50',
        held: '30.00',
        total: '109.50',
      });
    });

    it('reads both buckets in one grouped query', async () => {
      const wallet = await service.createWallet('7');
      const balancesSpy = jest.spyOn(ledger, 'balances');
      const sumSpy = jest.spyOn(ledger, 'sum');

      await service.getBalance(wallet.walletId);

      expect(balancesSpy).toHaveBeenCalledTimes(1);
      expect(balancesSpy).toHaveBeenCalledWith(wallet.walletId);
      expect(sumSpy).not.toHaveBeenCalled();
    });
  });

  describe('hold', () => {
    it('rejects an unknown wallet', async () => {
      transactions.tx.wallet = null;

      await expect(
        service.hold('404', '10.00', 'p1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects when the available balance is insufficient', async () => {
      const wallet = await service.createWallet('7');
      transactions.tx.wallet = wallet;
      transactions.tx.balanceSnapshot = {
        available: '50.00',
        held: '0.00',
      };

      await expect(
        service.hold(wallet.walletId, '80.00', 'p1'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(transactions.tx.createHold).not.toHaveBeenCalled();
      expect(transactions.tx.appendLedger).not.toHaveBeenCalled();
    });

    it('creates an ACTIVE hold and moves money from available to held', async () => {
      const wallet = await service.createWallet('7');
      transactions.tx.wallet = wallet;
      transactions.tx.balanceSnapshot = {
        available: '100.00',
        held: '0.00',
      };

      const hold = await service.hold(wallet.walletId, '40.00', 'p1');

      expect(hold.status).toBe(HoldStatus.ACTIVE);
      expect(transactions.tx.lockWallet).toHaveBeenCalledWith(
        wallet.walletId,
      );
      expect(transactions.tx.createHold).toHaveBeenCalledWith({
        walletId: wallet.walletId,
        paymentId: 'p1',
        amount: '40.00',
        status: HoldStatus.ACTIVE,
      });
      expect(transactions.tx.appendLedger).toHaveBeenCalledWith([
        expect.objectContaining({
          walletId: wallet.walletId,
          entryType: LedgerEntryType.HOLD,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '-40.00',
          holdId: '1',
          paymentId: 'p1',
        }),
        expect.objectContaining({
          walletId: wallet.walletId,
          entryType: LedgerEntryType.HOLD,
          balanceBucket: BalanceBucket.HELD,
          amount: '40.00',
          holdId: '1',
          paymentId: 'p1',
        }),
      ]);
    });

    it('rejects a zero or negative amount', async () => {
      const wallet = await service.createWallet('7');
      transactions.tx.wallet = wallet;
      transactions.tx.balanceSnapshot = {
        available: '100.00',
        held: '0.00',
      };

      await expect(
        service.hold(wallet.walletId, '0'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.hold(wallet.walletId, '-5.00'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a JavaScript number amount', async () => {
      const wallet = await service.createWallet('7');

      await expect(
        service.hold(wallet.walletId, 10 as unknown as string),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('release', () => {
    it('rejects an unknown hold', async () => {
      transactions.tx.hold = null;

      await expect(service.release('404')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('releases an ACTIVE hold and moves money back to available', async () => {
      const wallet = await service.createWallet('7');
      const hold = makeHold({ walletId: wallet.walletId });
      transactions.tx.wallet = wallet;
      transactions.tx.hold = hold;

      const released = await service.release(hold.holdId);

      expect(released.status).toBe(HoldStatus.RELEASED);
      expect(transactions.tx.appendLedger).toHaveBeenCalledWith([
        expect.objectContaining({
          entryType: LedgerEntryType.RELEASE,
          balanceBucket: BalanceBucket.HELD,
          amount: '-40.00',
          holdId: '1',
        }),
        expect.objectContaining({
          entryType: LedgerEntryType.RELEASE,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '40.00',
          holdId: '1',
        }),
      ]);
      expect(transactions.tx.updateHoldStatus).toHaveBeenCalledWith(
        hold,
        HoldStatus.RELEASED,
      );
    });

    it('rejects a second release without writing ledger entries', async () => {
      const wallet = await service.createWallet('7');
      const hold = makeHold({
        walletId: wallet.walletId,
        status: HoldStatus.RELEASED,
      });
      transactions.tx.wallet = wallet;
      transactions.tx.hold = hold;

      await expect(service.release(hold.holdId)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(transactions.tx.appendLedger).not.toHaveBeenCalled();
    });
  });

  describe('charge', () => {
    it('rejects an unknown hold', async () => {
      transactions.tx.hold = null;

      await expect(service.charge('404')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('charges an ACTIVE hold by consuming the held amount', async () => {
      const wallet = await service.createWallet('7');
      const hold = makeHold({ walletId: wallet.walletId });
      transactions.tx.wallet = wallet;
      transactions.tx.hold = hold;

      const charged = await service.charge(hold.holdId);

      expect(charged.status).toBe(HoldStatus.CHARGED);
      expect(transactions.tx.appendLedger).toHaveBeenCalledWith([
        expect.objectContaining({
          entryType: LedgerEntryType.CHARGE,
          balanceBucket: BalanceBucket.HELD,
          amount: '-40.00',
          holdId: '1',
        }),
      ]);
      expect(transactions.tx.updateHoldStatus).toHaveBeenCalledWith(
        hold,
        HoldStatus.CHARGED,
      );
    });

    it('rejects a second charge without writing ledger entries', async () => {
      const wallet = await service.createWallet('7');
      const hold = makeHold({
        walletId: wallet.walletId,
        status: HoldStatus.CHARGED,
      });
      transactions.tx.wallet = wallet;
      transactions.tx.hold = hold;

      await expect(service.charge(hold.holdId)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(transactions.tx.appendLedger).not.toHaveBeenCalled();
    });
  });

  describe('credit', () => {
    it('rejects an unknown wallet', async () => {
      transactions.tx.wallet = null;

      await expect(
        service.credit('404', '10.00', {
          entryType: LedgerEntryType.TOPUP,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('adds available balance with the supplied reference', async () => {
      const wallet = await service.createWallet('7');
      transactions.tx.wallet = wallet;

      const entry = await service.credit(wallet.walletId, '25.50', {
        entryType: LedgerEntryType.TOPUP,
        topupId: 't1',
      });

      expect(entry.entryType).toBe(LedgerEntryType.TOPUP);
      expect(transactions.tx.appendLedger).toHaveBeenCalledWith([
        expect.objectContaining({
          walletId: wallet.walletId,
          entryType: LedgerEntryType.TOPUP,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '25.50',
          topupId: 't1',
        }),
      ]);
    });

    it('rejects an entry type that is not a credit', async () => {
      const wallet = await service.createWallet('7');

      await expect(
        service.credit(wallet.walletId, '10.00', {
          entryType: LedgerEntryType.CHARGE,
        } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a zero or negative amount', async () => {
      const wallet = await service.createWallet('7');

      await expect(
        service.credit(wallet.walletId, '0', {
          entryType: LedgerEntryType.TOPUP,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.credit(wallet.walletId, '-1.00', {
          entryType: LedgerEntryType.TOPUP,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a JavaScript number amount', async () => {
      const wallet = await service.createWallet('7');

      await expect(
        service.credit(wallet.walletId, 10 as unknown as string, {
          entryType: LedgerEntryType.TOPUP,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('postEntry', () => {
    it('rejects an unknown wallet', async () => {
      await expect(
        service.postEntry({
          walletId: '404',
          entryType: LedgerEntryType.TOPUP,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '10.00',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each(['0', '1.234', 'abc'])(
      'rejects an invalid amount: %s',
      async (amount) => {
        const wallet = await service.createWallet('7');

        await expect(
          service.postEntry({
            walletId: wallet.walletId,
            entryType: LedgerEntryType.TOPUP,
            balanceBucket: BalanceBucket.AVAILABLE,
            amount,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects a JavaScript number amount', async () => {
      const wallet = await service.createWallet('7');

      await expect(
        service.postEntry({
          walletId: wallet.walletId,
          entryType: LedgerEntryType.TOPUP,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: 10 as unknown as string,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('stores a normalised entry and returns it', async () => {
      const wallet = await service.createWallet('7');

      const entry = await service.postEntry({
        walletId: wallet.walletId,
        entryType: LedgerEntryType.TOPUP,
        balanceBucket: BalanceBucket.AVAILABLE,
        amount: '25.5',
        topupId: '9',
      });

      expect(entry.amount).toBe('25.50');
      expect(entry.topupId).toBe('9');
      expect(ledger.entries).toHaveLength(1);
    });

    it('accepts a negative amount for a debit entry', async () => {
      const wallet = await service.createWallet('7');

      const entry = await service.postEntry({
        walletId: wallet.walletId,
        entryType: LedgerEntryType.CHARGE,
        balanceBucket: BalanceBucket.AVAILABLE,
        amount: '-15.00',
      });

      expect(entry.amount).toBe('-15.00');
    });

    it('rejects when the ledger repository does not return the saved entry', async () => {
      const wallet = await service.createWallet('7');
      jest.spyOn(ledger, 'append').mockResolvedValueOnce([]);

      await expect(
        service.postEntry({
          walletId: wallet.walletId,
          entryType: LedgerEntryType.TOPUP,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '10.00',
        }),
      ).rejects.toThrow('Ledger append returned no entry');
    });

    it('reflects every posted entry in the computed balance', async () => {
      const wallet = await service.createWallet('7');

      await service.postEntry({
        walletId: wallet.walletId,
        entryType: LedgerEntryType.TOPUP,
        balanceBucket: BalanceBucket.AVAILABLE,
        amount: '100.00',
      });
      await service.postEntry({
        walletId: wallet.walletId,
        entryType: LedgerEntryType.CHARGE,
        balanceBucket: BalanceBucket.AVAILABLE,
        amount: '-25.25',
      });
      await service.postEntry({
        walletId: wallet.walletId,
        entryType: LedgerEntryType.HOLD,
        balanceBucket: BalanceBucket.HELD,
        amount: '40.00',
      });

      await expect(service.getBalance(wallet.walletId)).resolves.toEqual({
        available: '74.75',
        held: '40.00',
        total: '114.75',
      });
    });
  });
});
