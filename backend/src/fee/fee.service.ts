import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import {
  assertMoneyAmount,
  InvalidMoneyAmountError,
} from '../wallet/domain/money';
import type { FeeCalculation } from './domain/fee-calculation.interface';
import type { FeeRulesRepository } from './domain/fee-rules.repository';
import type { ServiceType } from './domain/service-type.enum';
import { FEE_RULES_REPOSITORY } from './fee.tokens';
import { createFeeStrategy } from './strategies/create-fee-strategy';
import { ZeroFeeStrategy } from './strategies/zero-fee.strategy';

@Injectable()
export class FeeService {
  constructor(
    @Inject(FEE_RULES_REPOSITORY)
    private readonly rules: FeeRulesRepository,
  ) {}

  async calculate(
    serviceType: ServiceType,
    amount: string | Decimal,
    date: Date,
  ): Promise<FeeCalculation> {
    const value = this.toPositiveAmount(amount);

    // The promotion strategy wins over the biller's normal rule.
    const promotion = await this.rules.findActivePromotion(serviceType, date);
    if (promotion) {
      const strategy = new ZeroFeeStrategy(promotion.feeAmount);
      return {
        serviceType,
        fee: strategy.calculate(value),
        promotion: true,
      };
    }

    const rule = await this.rules.findActiveRule(serviceType);
    if (!rule) {
      throw new NotFoundException(`No active fee rule for ${serviceType}`);
    }
    const tiers =
      rule.strategy === 'TIERED' ? await this.rules.findTiers(rule.ruleId) : [];
    const strategy = createFeeStrategy(rule, tiers);

    return {
      serviceType,
      fee: strategy.calculate(value),
      promotion: false,
    };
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
}
