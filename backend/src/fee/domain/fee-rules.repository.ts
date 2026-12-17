import type { ServiceType } from './service-type.enum';

export type FeeStrategyKind = 'FIXED' | 'PERCENTAGE_MINIMUM' | 'TIERED';

export interface FeeRuleRecord {
  ruleId: string;
  serviceType: ServiceType;
  strategy: FeeStrategyKind;
  fixedAmount: string | null;
  percentage: string | null;
  minimumAmount: string | null;
}

export interface FeeTierRecord {
  upToAmount: string | null;
  feeAmount: string;
}

export interface FeePromotionRecord {
  serviceType: ServiceType;
  feeAmount: string;
  startDate: Date;
  endDate: Date;
  active: boolean;
}

export interface FeeRulesRepository {
  findActiveRule(serviceType: ServiceType): Promise<FeeRuleRecord | null>;
  findTiers(ruleId: string): Promise<FeeTierRecord[]>;
  findActivePromotion(
    serviceType: ServiceType,
    date: Date,
  ): Promise<FeePromotionRecord | null>;
}
