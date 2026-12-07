import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { BalanceBucket } from './domain/balance-bucket.enum';
import type { LedgerRepository } from './domain/ledger.repository';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import {
  InvalidMoneyAmountError,
  assertMoneyAmount,
  formatMoney,
} from './domain/money';
import type { WalletRepository } from './domain/wallet.repository';
import type { LedgerEntry } from './entities/ledger-entry.entity';
import type { Wallet } from './entities/wallet.entity';
import { LEDGER_REPOSITORY, WALLET_REPOSITORY } from './wallet.tokens';

export interface WalletBalance {
  available: string;
  held: string;
  total: string;
}

export interface PostLedgerEntry {
  walletId: string;
  entryType: LedgerEntryType;
  balanceBucket: BalanceBucket;
  amount: string | Decimal;
  paymentId?: string | null;
  topupId?: string | null;
  refundRequestId?: string | null;
  commissionId?: string | null;
  holdId?: string | null;
}

@Injectable()
export class WalletService {
  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly wallets: WalletRepository,
    @Inject(LEDGER_REPOSITORY)
    private readonly ledger: LedgerRepository,
  ) {}

  async createWallet(userId: string, currency = 'EGP'): Promise<Wallet> {
    const normalizedUserId = userId?.trim();

    if (!normalizedUserId) {
      throw new BadRequestException('userId is required');
    }

    const normalizedCurrency = (currency ?? 'EGP').trim().toUpperCase();

    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      throw new BadRequestException(
        'currency must be a three-letter code such as EGP',
      );
    }

    const existing = await this.wallets.findByUserId(normalizedUserId);

    if (existing) {
      throw new ConflictException('User already has a wallet');
    }

    return this.wallets.create({
      userId: normalizedUserId,
      currency: normalizedCurrency,
    });
  }

  async getBalance(walletId: string): Promise<WalletBalance> {
    const wallet = await this.wallets.findById(walletId);

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    const [available, held] = await Promise.all([
      this.ledger.sum(walletId, BalanceBucket.AVAILABLE),
      this.ledger.sum(walletId, BalanceBucket.HELD),
    ]);

    const availableAmount = new Decimal(available);
    const heldAmount = new Decimal(held);

    return {
      available: formatMoney(availableAmount),
      held: formatMoney(heldAmount),
      total: formatMoney(availableAmount.plus(heldAmount)),
    };
  }

  async postEntry(input: PostLedgerEntry): Promise<LedgerEntry> {
    const wallet = await this.wallets.findById(input.walletId);

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    let amount: Decimal;

    try {
      amount = assertMoneyAmount(input.amount);
    } catch (error) {
      if (error instanceof InvalidMoneyAmountError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }

    const [saved] = await this.ledger.append([
      {
        walletId: input.walletId,
        entryType: input.entryType,
        balanceBucket: input.balanceBucket,
        amount: formatMoney(amount),
        paymentId: input.paymentId ?? null,
        topupId: input.topupId ?? null,
        refundRequestId: input.refundRequestId ?? null,
        commissionId: input.commissionId ?? null,
        holdId: input.holdId ?? null,
      },
    ]);

    if (!saved) {
      throw new Error('Ledger append returned no entry');
    }

    return saved;
  }
}
