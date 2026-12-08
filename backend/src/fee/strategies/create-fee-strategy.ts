import { NotFoundException } from '@nestjs/common';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import type {
  FeeRuleRecord,
  FeeTierRecord,
} from '../domain/fee-rules.repository';
import { FixedFeeStrategy } from './fixed-fee.strategy';
import { PercentageMinimumFeeStrategy } from './percentage-minimum-fee.strategy';
import { TieredFeeStrategy } from './tiered-fee.strategy';

export function createFeeStrategy(
  rule: FeeRuleRecord,
  tiers: FeeTierRecord[],
): FeeStrategy {
  switch (rule.strategy) {
    case 'FIXED':
      return new FixedFeeStrategy(rule.fixedAmount, rule.serviceType);
    case 'PERCENTAGE_MINIMUM':
      return new PercentageMinimumFeeStrategy(
        rule.percentage,
        rule.minimumAmount,
        rule.serviceType,
      );
    case 'TIERED':
      return new TieredFeeStrategy(tiers, rule.serviceType);
    default:
      throw new NotFoundException(
        `Unsupported fee strategy for ${rule.serviceType}`,
      );
  }
}
