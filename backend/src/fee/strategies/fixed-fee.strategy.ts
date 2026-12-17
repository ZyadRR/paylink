import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { requiredDecimal } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';
import type { ServiceType } from '../domain/service-type.enum';

export class FixedFeeStrategy implements FeeStrategy {
  private readonly amount: Decimal;

  constructor(
    fixedAmount: string | null,
    serviceType: ServiceType,
  ) {
    this.amount = requiredDecimal(fixedAmount, 'fixedAmount', serviceType);
  }

  calculate(_amount: Decimal): string {
    return roundMoneyHalfUpToCents(this.amount).toFixed(2);
  }
}
