import { NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { FeeStrategy } from '../domain/fee-strategy.interface';
import { roundMoneyHalfUpToCents } from '../domain/rounding';
import type { FeeTierRecord } from '../domain/fee-rules.repository';
import type { ServiceType } from '../domain/service-type.enum';

export class TieredFeeStrategy implements FeeStrategy {
  constructor(
    private readonly tiers: FeeTierRecord[],
    private readonly serviceType: ServiceType,
  ) {}

  calculate(amount: Decimal): string {
    const tier = this.tiers.find(
      (candidate) =>
        candidate.upToAmount === null ||
        !amount.greaterThan(candidate.upToAmount),
    );
    if (!tier) {
      throw new NotFoundException(`No fee tier for ${this.serviceType}`);
    }
    return roundMoneyHalfUpToCents(new Decimal(tier.feeAmount)).toFixed(2);
  }
}
