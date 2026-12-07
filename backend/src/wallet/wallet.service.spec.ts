import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { BalanceBucket } from './domain/balance-bucket.enum';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import type {
  LedgerRepository,
  NewLedgerEntry,
} from './domain/ledger.repository';
import type {
  CreateWalletData,
  WalletRepository,
} from './domain/wallet.repository';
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

describe('WalletService', () => {
  let wallets: InMemoryWalletRepository;
  let ledger: InMemoryLedgerRepository;
  let service: WalletService;

  beforeEach(() => {
    wallets = new InMemoryWalletRepository();
    ledger = new InMemoryLedgerRepository();
    service = new WalletService(wallets, ledger);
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
