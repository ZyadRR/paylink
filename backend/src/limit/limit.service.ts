import { Inject, Injectable } from '@nestjs/common';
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

@Injectable()
export class LimitService {
  constructor(
    @Inject(LIMIT_RULES_REPOSITORY)
    private readonly repository: LimitRulesRepository,
  ) {}

  async getLimits(
    verificationLevel: VerificationLevel | string,
  ): Promise<AccountLimits> {
    void verificationLevel;
    return {
      verificationLevel: VerificationLevel.BASIC,
      dailyLimit: '0.00',
      perPaymentMin: '0.00',
      perPaymentMax: '0.00',
    };
  }

  async listLimits(): Promise<LimitRuleRecord[]> {
    return [];
  }
}
