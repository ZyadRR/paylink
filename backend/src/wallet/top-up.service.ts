import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Decimal from 'decimal.js';
import { Repository } from 'typeorm';
import { LedgerEntryType } from './domain/ledger-entry-type.enum';
import { TopUpMethod } from './domain/top-up-method.enum';
import { TopUpStatus } from './domain/top-up-status.enum';
import { InvalidMoneyAmountError, assertMoneyAmount, formatMoney } from './domain/money';
import { TopUp } from './entities/top-up.entity';
import { WalletService } from './wallet.service';
import { WalletViewService } from './wallet-view.service';

export interface SimulatedTopUpInput {
  amount: string;
  method: TopUpMethod;
}

@Injectable()
export class TopUpService {
  constructor(
    @InjectRepository(TopUp)
    private readonly topUps: Repository<TopUp>,
    private readonly walletService: WalletService,
    private readonly walletView: WalletViewService,
  ) {}

  async simulateForUser(userId: string, input: SimulatedTopUpInput) {
    const amount = this.toPositiveAmount(input.amount);
    const wallet = await this.walletView.getOwnedWallet(userId);
    const topUp = await this.topUps.save(
      this.topUps.create({
        walletId: wallet.walletId,
        amount: formatMoney(amount),
        method: input.method,
        status: TopUpStatus.PENDING,
      }),
    );

    let ledgerEntry;
    try {
      ledgerEntry = await this.walletService.credit(wallet.walletId, amount, {
        entryType: LedgerEntryType.TOPUP,
        topupId: topUp.topUpId,
      });
    } catch (error) {
      topUp.status = TopUpStatus.FAILED;
      await this.topUps.save(topUp);
      throw error;
    }

    topUp.status = TopUpStatus.SUCCEEDED;
    const completed = await this.topUps.save(topUp);

    return {
      topUpId: completed.topUpId,
      walletId: completed.walletId,
      amount: completed.amount,
      method: completed.method,
      status: completed.status,
      createdAt: completed.createdAt,
      updatedAt: completed.updatedAt,
      ledgerEntryId: ledgerEntry.entryId,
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
