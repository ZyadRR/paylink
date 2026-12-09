import { BadRequestException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { ChainedFraudRule, FraudContext } from '../fraud-rule.interface';
export class AmountLimitRule extends ChainedFraudRule {
  protected validate(c: FraudContext): void {
    const amount = new Decimal(c.amount);
    if (amount.lessThan(5) || amount.greaterThan(10000))
      throw new BadRequestException(
        'Payment amount must be between 5.00 and 10000.00 EGP',
      );
    const limit = c.dailyLimit;
    if (new Decimal(c.todayPaidAmount).plus(amount).greaterThan(limit))
      throw new BadRequestException(
        `Daily payment limit of ${limit} EGP exceeded`,
      );
  }
}
