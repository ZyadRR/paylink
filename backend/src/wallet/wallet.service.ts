import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { BalanceBucket } from './domain/balance-bucket.enum';
import { HoldStatus } from './domain/hold-status.enum';
import type { LedgerRepository } from './domain/ledger.repository';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import {
  InvalidMoneyAmountError,
  assertMoneyAmount,
  formatMoney,
} from './domain/money';
import type {
  WalletAuditContext,
  WalletTransactionRunner,
} from './domain/wallet-transaction';
import type { WalletRepository } from './domain/wallet.repository';
import type { Hold } from './entities/hold.entity';
import type { LedgerEntry } from './entities/ledger-entry.entity';
import type { Wallet } from './entities/wallet.entity';
import {
  LEDGER_REPOSITORY,
  WALLET_REPOSITORY,
  WALLET_TRANSACTION_RUNNER,
} from './wallet.tokens';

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

export interface CreditReference {
  entryType:
    | LedgerEntryType.TOPUP
    | LedgerEntryType.COMMISSION
    | LedgerEntryType.FEE_INCOME;
  topupId?: string | null;
  commissionId?: string | null;
  paymentId?: string | null;
}

export type { WalletAuditContext } from './domain/wallet-transaction';

@Injectable()
export class WalletService {
  constructor(
    @Inject(WALLET_REPOSITORY)
    private readonly wallets: WalletRepository,
    @Inject(LEDGER_REPOSITORY)
    private readonly ledger: LedgerRepository,
    @Inject(WALLET_TRANSACTION_RUNNER)
    private readonly transactions: WalletTransactionRunner,
    @Optional()
    private readonly audit?: AuditService,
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

    const balances = await this.ledger.balances(walletId);
    const availableAmount = new Decimal(balances.available);
    const heldAmount = new Decimal(balances.held);

    return {
      available: formatMoney(availableAmount),
      held: formatMoney(heldAmount),
      total: formatMoney(availableAmount.plus(heldAmount)),
    };
  }

  async hold(
    walletId: string,
    amount: string | Decimal,
    paymentId: string | null = null,
    audit?: WalletAuditContext,
  ): Promise<Hold> {
    const value = this.toPositiveAmount(amount);
    const normalizedAmount = formatMoney(value);

    return this.transactions.run(async (tx) => {
      const wallet = await tx.lockWallet(walletId);

      if (!wallet) {
        throw new NotFoundException('Wallet not found');
      }

      const balances = await tx.balances(walletId);

      if (new Decimal(balances.available).lessThan(value)) {
        throw new ConflictException('Insufficient available balance');
      }

      const hold = await tx.createHold({
        walletId,
        paymentId: paymentId ?? null,
        amount: normalizedAmount,
        status: HoldStatus.ACTIVE,
      });

      await tx.appendLedger([
        {
          walletId,
          entryType: LedgerEntryType.HOLD,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: formatMoney(value.negated()),
          paymentId: paymentId ?? null,
          holdId: hold.holdId,
        },
        {
          walletId,
          entryType: LedgerEntryType.HOLD,
          balanceBucket: BalanceBucket.HELD,
          amount: normalizedAmount,
          paymentId: paymentId ?? null,
          holdId: hold.holdId,
        },
      ]);

      if (audit) {
        await tx.recordAudit?.({
          actorUserId: audit.actorUserId,
          action: 'WALLET_HOLD',
          entityType: 'hold',
          entityId: hold.holdId,
          reason: audit.reason ?? null,
          before: null,
          after: {
            walletId,
            paymentId: paymentId ?? null,
            amount: normalizedAmount,
            status: hold.status,
          },
        });
      }

      return hold;
    });
  }

  async release(holdId: string, audit?: WalletAuditContext): Promise<Hold> {
    return this.transactions.run(async (tx) => {
      const snapshot = await tx.findHold(holdId);

      if (!snapshot) {
        throw new NotFoundException('Hold not found');
      }

      const wallet = await tx.lockWallet(snapshot.walletId);

      if (!wallet) {
        throw new NotFoundException('Wallet not found');
      }

      const hold = await tx.lockHold(holdId);

      if (!hold) {
        throw new NotFoundException('Hold not found');
      }

      this.assertActiveHold(hold);

      const amount = new Decimal(hold.amount);

      await tx.appendLedger([
        {
          walletId: hold.walletId,
          entryType: LedgerEntryType.RELEASE,
          balanceBucket: BalanceBucket.HELD,
          amount: formatMoney(amount.negated()),
          holdId: hold.holdId,
        },
        {
          walletId: hold.walletId,
          entryType: LedgerEntryType.RELEASE,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: formatMoney(amount),
          holdId: hold.holdId,
        },
      ]);

      const updated = await tx.updateHoldStatus(hold, HoldStatus.RELEASED);

      if (audit) {
        await tx.recordAudit?.({
          actorUserId: audit.actorUserId,
          action: 'WALLET_RELEASE',
          entityType: 'hold',
          entityId: updated.holdId,
          reason: audit.reason ?? null,
          before: { status: HoldStatus.ACTIVE },
          after: { status: updated.status },
        });
      }

      return updated;
    });
  }

  async charge(holdId: string, audit?: WalletAuditContext): Promise<Hold> {
    return this.transactions.run(async (tx) => {
      const snapshot = await tx.findHold(holdId);

      if (!snapshot) {
        throw new NotFoundException('Hold not found');
      }

      const wallet = await tx.lockWallet(snapshot.walletId);

      if (!wallet) {
        throw new NotFoundException('Wallet not found');
      }

      const hold = await tx.lockHold(holdId);

      if (!hold) {
        throw new NotFoundException('Hold not found');
      }

      this.assertActiveHold(hold);

      const amount = new Decimal(hold.amount);

      await tx.appendLedger([
        {
          walletId: hold.walletId,
          entryType: LedgerEntryType.CHARGE,
          balanceBucket: BalanceBucket.HELD,
          amount: formatMoney(amount.negated()),
          holdId: hold.holdId,
        },
      ]);

      const updated = await tx.updateHoldStatus(hold, HoldStatus.CHARGED);

      if (audit) {
        await tx.recordAudit?.({
          actorUserId: audit.actorUserId,
          action: 'WALLET_CHARGE',
          entityType: 'hold',
          entityId: updated.holdId,
          reason: audit.reason ?? null,
          before: { status: HoldStatus.ACTIVE },
          after: { status: updated.status },
        });
      }

      return updated;
    });
  }

  async credit(
    walletId: string,
    amount: string | Decimal,
    ref: CreditReference,
    audit?: WalletAuditContext,
  ): Promise<LedgerEntry> {
    const value = this.toPositiveAmount(amount);
    this.assertCreditReference(ref);

    return this.transactions.run(async (tx) => {
      const wallet = await tx.lockWallet(walletId);

      if (!wallet) {
        throw new NotFoundException('Wallet not found');
      }

      const [entry] = await tx.appendLedger([
        {
          walletId,
          entryType: ref.entryType,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: formatMoney(value),
          paymentId: ref.paymentId ?? null,
          topupId: ref.topupId ?? null,
          commissionId: ref.commissionId ?? null,
        },
      ]);

      if (!entry) {
        throw new Error('Ledger append returned no entry');
      }

      if (audit) {
        await tx.recordAudit?.({
          actorUserId: audit.actorUserId,
          action: 'WALLET_CREDIT',
          entityType: 'ledger_entry',
          entityId: entry.entryId,
          reason: audit.reason ?? null,
          before: null,
          after: {
            walletId,
            entryType: ref.entryType,
            amount: formatMoney(value),
            paymentId: ref.paymentId ?? null,
            topupId: ref.topupId ?? null,
            commissionId: ref.commissionId ?? null,
          },
        });
      }

      return entry;
    });
  }

  async postEntry(
    input: PostLedgerEntry,
    audit?: WalletAuditContext,
  ): Promise<LedgerEntry> {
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

    if (audit) {
      await this.audit?.record({
        actorUserId: audit.actorUserId,
        action: 'WALLET_ENTRY',
        entityType: 'ledger_entry',
        entityId: saved.entryId,
        reason: audit.reason ?? null,
        before: null,
        after: {
          walletId: input.walletId,
          entryType: input.entryType,
          balanceBucket: input.balanceBucket,
          amount: formatMoney(amount),
        },
      });
    }

    return saved;
  }

  private toPositiveAmount(amount: string | Decimal): Decimal {
    let value: Decimal;

    try {
      value = assertMoneyAmount(amount);
    } catch (error) {
      if (error instanceof InvalidMoneyAmountError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }

    if (!value.isPositive()) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    return value;
  }

  private assertActiveHold(hold: Hold): void {
    if (hold.status !== HoldStatus.ACTIVE) {
      throw new ConflictException(
        `Hold is ${hold.status} and cannot be changed again`,
      );
    }
  }

  private assertCreditReference(ref: CreditReference): void {
    const allowed = new Set<LedgerEntryType>([
      LedgerEntryType.TOPUP,
      LedgerEntryType.COMMISSION,
      LedgerEntryType.FEE_INCOME,
    ]);

    if (!ref || !allowed.has(ref.entryType)) {
      throw new BadRequestException(
        'Credit entry type must be TOPUP, COMMISSION or FEE_INCOME',
      );
    }
  }
}
