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
import { roundMoneyHalfUpToCents } from './domain/rounding';
import type { ServiceType } from './domain/service-type.enum';
import { FEE_RULES_REPOSITORY } from './fee.tokens';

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

    // A promotion overrides every rule for the selected biller.
    const promotion = await this.rules.findActivePromotion(serviceType, date);
    if (promotion) {
      return {
        serviceType,
        fee: roundMoneyHalfUpToCents(new Decimal(promotion.feeAmount)).toFixed(2),
        promotion: true,
      };
    }

    const rule = await this.rules.findActiveRule(serviceType);
    if (!rule) {
      throw new NotFoundException(`No active fee rule for ${serviceType}`);
    }

    let fee: Decimal;
    if (rule.strategy === 'FIXED') {
      fee = this.required(rule.fixedAmount, 'fixedAmount', serviceType);
    } else if (rule.strategy === 'PERCENTAGE_MINIMUM') {
      const percentage = this.required(rule.percentage, 'percentage', serviceType);
      const minimum = this.required(rule.minimumAmount, 'minimumAmount', serviceType);
      fee = roundMoneyHalfUpToCents(value.times(percentage));
      if (fee.lessThan(minimum)) {
        fee = minimum;
      }
    } else if (rule.strategy === 'TIERED') {
      const tiers = await this.rules.findTiers(rule.ruleId);
      const tier = tiers.find(
        (candidate) =>
          candidate.upToAmount === null ||
          !value.greaterThan(candidate.upToAmount),
      );
      if (!tier) {
        throw new NotFoundException(`No fee tier for ${serviceType}`);
      }
      fee = roundMoneyHalfUpToCents(new Decimal(tier.feeAmount));
    } else {
      throw new NotFoundException(`Unsupported fee strategy for ${serviceType}`);
    }

    return {
      serviceType,
      fee: roundMoneyHalfUpToCents(fee).toFixed(2),
      promotion: false,
    };
  }

  private required(
    value: string | null,
    field: string,
    serviceType: ServiceType,
  ): Decimal {
    if (value === null) {
      throw new NotFoundException(
        `Fee rule for ${serviceType} is missing ${field}`,
      );
    }
    return new Decimal(value);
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
