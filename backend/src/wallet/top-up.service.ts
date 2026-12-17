import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Decimal from 'decimal.js';
import { Repository } from 'typeorm';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import { TopUpMethod } from './domain/top-up-method.enum';
import { TopUpStatus } from './domain/top-up-status.enum';
import { InvalidMoneyAmountError, assertMoneyAmount, formatMoney } from './domain/money';
import { LedgerEntry } from './entities/ledger-entry.entity';
import { TopUp } from './entities/top-up.entity';
import { WalletService } from './wallet.service';
import { WalletViewService } from './wallet-view.service';

export interface SimulatedTopUpInput {
  amount: string;
  method: TopUpMethod;
  idempotencyKey?: string | null;
}

export interface TopUpResult {
  topUpId: string;
  walletId: string;
  userId: string;
  amount: string;
  method: TopUpMethod;
  status: TopUpStatus;
  createdAt: Date;
  updatedAt: Date;
  ledgerEntryId: string | null;
}

@Injectable()
export class TopUpService {
  constructor(
    @InjectRepository(TopUp)
    private readonly topUps: Repository<TopUp>,
    private readonly walletService: WalletService,
    private readonly walletView: WalletViewService,
  ) {}

  private currentLedgerEntryId: string | null = null;

  async simulateForUser(userId: string, input: SimulatedTopUpInput): Promise<TopUpResult> {
    const amount = this.toPositiveAmount(input.amount);
    const wallet = await this.walletView.getOwnedWallet(userId);
    const idempotencyKey = input.idempotencyKey?.trim() || null;
    this.currentLedgerEntryId = null;

    if (idempotencyKey) {
      const existing = await this.topUps.findOne({
        where: { userId, idempotencyKey },
      });
      if (existing) {
        const credit = await this.findCredit(existing.topUpId);
        this.currentLedgerEntryId = credit?.entryId ?? null;
        return this.toResult(existing);
      }
    }

    const topUp = await this.persistPending(
      userId,
      wallet.walletId,
      amount,
      input.method,
      idempotencyKey,
    );

    await this.completeCredit(topUp, amount);
    const refreshed = await this.topUps.findOneBy({ topUpId: topUp.topUpId });
    return this.toResult(refreshed ?? topUp);
  }

  private async persistPending(
    userId: string,
    walletId: string,
    amount: Decimal,
    method: TopUpMethod,
    idempotencyKey: string | null,
  ): Promise<TopUp> {
    const create = async () =>
      this.topUps.save(
        this.topUps.create({
          userId,
          walletId,
          amount: formatMoney(amount),
          method,
          status: TopUpStatus.PENDING,
          idempotencyKey,
        }),
      );

    if (!idempotencyKey) {
      return create();
    }

    try {
      return await create();
    } catch (error) {
      const existing = await this.topUps.findOne({
        where: { userId, idempotencyKey },
      });
      if (existing) {
        return existing;
      }
      throw error;
    }
  }

  private async completeCredit(topUp: TopUp, amount: Decimal): Promise<void> {
    if (topUp.status === TopUpStatus.SUCCEEDED) {
      return;
    }

    const existingCredit = await this.findCredit(topUp.topUpId);
    let ledgerEntryId = existingCredit?.entryId ?? null;

    if (!ledgerEntryId) {
      try {
        const entry = await this.walletService.credit(
          topUp.walletId,
          amount,
          {
            entryType: LedgerEntryType.TOPUP,
            topupId: topUp.topUpId,
          },
          {
            actorUserId: topUp.userId,
            reason: 'wallet top-up',
          },
        );
        ledgerEntryId = entry.entryId;
      } catch (error) {
        const recovered = await this.findCredit(topUp.topUpId);
        if (!recovered) {
          topUp.status = TopUpStatus.FAILED;
          await this.topUps.save(topUp);
          throw error;
        }
        ledgerEntryId = recovered.entryId;
      }
    }

    this.currentLedgerEntryId = ledgerEntryId;
    topUp.status = TopUpStatus.SUCCEEDED;
    await this.topUps.save(topUp);
  }

  private findCredit(topUpId: string) {
    return this.topUps.manager.findOne(LedgerEntry, {
      where: {
        topupId: topUpId,
        entryType: LedgerEntryType.TOPUP,
      },
    });
  }

  private toResult(topUp: TopUp): TopUpResult {
    return {
      topUpId: topUp.topUpId,
      walletId: topUp.walletId,
      userId: topUp.userId,
      amount: topUp.amount,
      method: topUp.method,
      status: topUp.status,
      createdAt: topUp.createdAt,
      updatedAt: topUp.updatedAt,
      ledgerEntryId: this.currentLedgerEntryId ?? null,
    };
  }

  private toPositiveAmount(value: string): Decimal {
    let amount: Decimal;

    try {
      amount = assertMoneyAmount(value);
    } catch (error) {
      if (error instanceof InvalidMoneyAmountError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    if (!amount.isPositive()) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    return amount;
  }
}
