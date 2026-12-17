import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { requiredDecimal } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';
import type { ServiceType } from '../domain/service-type.enum';

export class PercentageMinimumFeeStrategy implements FeeStrategy {
  private readonly percentage: Decimal;
  private readonly minimum: Decimal;

  constructor(
    percentage: string | null,
    minimumAmount: string | null,
    serviceType: ServiceType,
  ) {
    this.percentage = requiredDecimal(percentage, 'percentage', serviceType);
    this.minimum = requiredDecimal(
      minimumAmount,
      'minimumAmount',
      serviceType,
    );
  }

  calculate(amount: Decimal): string {
    const fee = roundMoneyHalfUpToCents(amount.times(this.percentage));
    return (fee.lessThan(this.minimum) ? this.minimum : fee).toFixed(2);
  }
}
