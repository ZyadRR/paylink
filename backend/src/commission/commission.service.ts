import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Decimal from 'decimal.js';
import { roundMoneyHalfUpToCents } from '../fee/domain/rounding';
import { LedgerEntryType } from '../wallet/domain/ledger-entry-type.enum';
import { WalletService } from '../wallet/wallet.service';
import { COMMISSION_REPOSITORY } from './commission.tokens';
import { CommissionStatus } from './domain/commission-status.enum';
import type {
  CommissionRecord,
  CommissionRepository,
} from './domain/commission.model';

@Injectable()
export class CommissionService {
  private readonly rate: Decimal;

  constructor(
    @Inject(COMMISSION_REPOSITORY)
    private readonly commissions: CommissionRepository,
    private readonly walletService: WalletService,
    config: ConfigService,
  ) {
    const rawRate = config.get<string>('COMMISSION_RATE') ?? '0.40';
    let rate: Decimal;
    try {
      rate = new Decimal(rawRate);
    } catch {
      throw new Error('COMMISSION_RATE must be a decimal fraction');
    }
    if (!rate.isFinite() || rate.isNegative() || rate.greaterThan(1)) {
      throw new Error('COMMISSION_RATE must be between 0 and 1');
    }
    this.rate = rate;
  }

  async creditForPayment(
    paymentId: string,
    agentWalletId: string,
    fee: string | Decimal,
  ): Promise<CommissionRecord | null> {
    const serviceFee = this.parseFee(fee);
    if (serviceFee.isZero()) {
      return null;
    }

    const amount = roundMoneyHalfUpToCents(serviceFee.times(this.rate));
    if (amount.isZero()) {
      return null;
    }

    const existing = await this.commissions.findByPayment(paymentId);
    if (existing) {
      return this.converge(existing, paymentId, agentWalletId, amount);
    }

    let record: CommissionRecord;
    try {
      record = await this.commissions.createPending({
        paymentId,
        agentWalletId,
        feeAmount: serviceFee.toFixed(2),
        amount: amount.toFixed(2),
      });
    } catch (error) {
      if (!this.isUniqueViolation(error)) {
        throw error;
      }
      const winner = await this.commissions.findByPayment(paymentId);
      if (!winner) {
        throw error;
      }
      return this.converge(winner, paymentId, agentWalletId, amount);
    }

    return this.creditAndComplete(record, paymentId, agentWalletId, amount);
  }

  private async converge(
    record: CommissionRecord,
    paymentId: string,
    agentWalletId: string,
    amount: Decimal,
  ): Promise<CommissionRecord> {
    if (record.status === CommissionStatus.COMPLETED) {
      return record;
    }

    const credited = await this.commissions.findLedgerCredit(
      record.commissionId,
    );
    if (credited) {
      return this.commissions.save({ ...record, status: CommissionStatus.COMPLETED });
    }

    return this.creditAndComplete(record, paymentId, agentWalletId, amount);
  }

  private async creditAndComplete(
    record: CommissionRecord,
    paymentId: string,
    agentWalletId: string,
    amount: Decimal,
  ): Promise<CommissionRecord> {
    try {
      await this.walletService.credit(agentWalletId, amount, {
        entryType: LedgerEntryType.COMMISSION,
        commissionId: record.commissionId,
        paymentId,
      });
      return await this.commissions.save({
        ...record,
        amount: amount.toFixed(2),
        status: CommissionStatus.COMPLETED,
      });
    } catch (error) {
      // The credit may have committed before a crash lost the response.
      const recovered = await this.commissions.findLedgerCredit(
        record.commissionId,
      );
      if (recovered) {
        return this.commissions.save({
          ...record,
          status: CommissionStatus.COMPLETED,
        });
      }
      await this.commissions.save({ ...record, status: CommissionStatus.FAILED });
      throw error;
    }
  }

  private parseFee(fee: string | Decimal): Decimal {
    if (typeof fee !== 'string' && !Decimal.isDecimal(fee)) {
      throw new BadRequestException('Money amount must be a string or Decimal');
    }
    let value: Decimal;
    try {
      value = new Decimal(fee);
    } catch {
      throw new BadRequestException('Money amount must be a valid number');
    }
    if (!value.isFinite()) {
      throw new BadRequestException('Money amount must be finite');
    }
    if (value.decimalPlaces() > 2) {
      throw new BadRequestException(
        'Money amount must have at most 2 decimal places',
      );
    }
    if (value.isNegative()) {
      throw new BadRequestException('Fee must not be negative');
    }
    return value;
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === '23505'
    );
  }
}
