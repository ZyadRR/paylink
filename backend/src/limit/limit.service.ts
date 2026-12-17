import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { formatMoney } from '../wallet/domain/money';
import type {
  LimitRuleRecord,
  LimitRulesRepository,
} from './domain/limit-rules.repository';
import { VerificationLevel } from './domain/verification-level.enum';
import { LIMIT_RULES_REPOSITORY } from './limit.tokens';

export interface AccountLimits {
  verificationLevel: VerificationLevel;
  dailyLimit: string;
  perPaymentMin: string;
  perPaymentMax: string;
}

const VALID_LEVELS = new Set<string>(Object.values(VerificationLevel));

@Injectable()
export class LimitService {
  constructor(
    @Inject(LIMIT_RULES_REPOSITORY)
    private readonly repository: LimitRulesRepository,
  ) {}

  async getLimits(
    verificationLevel: VerificationLevel | string,
  ): Promise<AccountLimits> {
    if (
      typeof verificationLevel !== 'string' ||
      !VALID_LEVELS.has(verificationLevel)
    ) {
      throw new BadRequestException(
        'verificationLevel must be BASIC or VERIFIED',
      );
    }

    const level = verificationLevel as VerificationLevel;
    const rule = await this.repository.findByLevel(level);
    if (!rule) {
      throw new NotFoundException(`Limit rule not found for ${level}`);
    }

    return {
      verificationLevel: rule.verificationLevel,
      dailyLimit: formatMoney(new Decimal(rule.dailyLimit)),
      perPaymentMin: formatMoney(new Decimal(rule.perPaymentMin)),
      perPaymentMax: formatMoney(new Decimal(rule.perPaymentMax)),
    };
  }

  async listLimits(): Promise<LimitRuleRecord[]> {
    const rows = await this.repository.findAll();
    return rows.map((row) => ({
      verificationLevel: row.verificationLevel,
      dailyLimit: formatMoney(new Decimal(row.dailyLimit)),
      perPaymentMin: formatMoney(new Decimal(row.perPaymentMin)),
      perPaymentMax: formatMoney(new Decimal(row.perPaymentMax)),
      updatedAt: row.updatedAt,
    }));
  }
}
