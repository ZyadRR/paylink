import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';

export class ZeroFeeStrategy implements FeeStrategy {
  constructor(private readonly feeAmount: string) {}

  calculate(_amount: Decimal): string {
    return roundMoneyHalfUpToCents(new Decimal(this.feeAmount)).toFixed(2);
  }
}
