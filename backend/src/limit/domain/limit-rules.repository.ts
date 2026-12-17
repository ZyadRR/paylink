import type { VerificationLevel } from './verification-level.enum';

export interface LimitRuleRecord {
  verificationLevel: VerificationLevel;
  dailyLimit: string;
  perPaymentMin: string;
  perPaymentMax: string;
  updatedAt: Date;
}

export interface LimitRulesRepository {
  findByLevel(
    verificationLevel: VerificationLevel,
  ): Promise<LimitRuleRecord | null>;
  findAll(): Promise<LimitRuleRecord[]>;
}
