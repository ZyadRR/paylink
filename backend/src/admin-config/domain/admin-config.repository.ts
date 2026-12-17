import type { EntityManager } from 'typeorm';
import type {
  FeeRuleRecord,
  FeeStrategyKind,
  FeeTierRecord,
} from '../../fee/domain/fee-rules.repository';
import type { ServiceType } from '../../fee/domain/service-type.enum';
import type { LimitRuleRecord } from '../../limit/domain/limit-rules.repository';
import type { VerificationLevel } from '../../limit/domain/verification-level.enum';

export interface AdminFeeRuleView extends FeeRuleRecord {
  active: boolean;
  tiers: FeeTierRecord[];
}

export interface AdminPromotionView {
  promotionId: string;
  serviceType: ServiceType;
  feeAmount: string;
  startDate: Date;
  endDate: Date;
  active: boolean;
}

export interface UpdateFeeRuleFields {
  fixedAmount?: string | null;
  percentage?: string | null;
  minimumAmount?: string | null;
  active?: boolean;
}

export interface CreatePromotionFields {
  serviceType: ServiceType;
  feeAmount: string;
  startDate: Date;
  endDate: Date;
  active: boolean;
}

export interface UpdatePromotionFields {
  serviceType?: ServiceType;
  feeAmount?: string;
  startDate?: Date;
  endDate?: Date;
  active?: boolean;
}

export interface UpdateLimitRuleFields {
  dailyLimit?: string;
  perPaymentMin?: string;
  perPaymentMax?: string;
}

export interface AdminConfigTransactionRunner {
  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T>;
}

export interface AdminConfigRepository {
  listFeeRules(manager?: EntityManager): Promise<AdminFeeRuleView[]>;
  findFeeRuleByService(
    serviceType: ServiceType,
    manager?: EntityManager,
  ): Promise<AdminFeeRuleView | null>;
  updateFeeRule(
    ruleId: string,
    strategy: FeeStrategyKind,
    fields: UpdateFeeRuleFields,
    tiers: FeeTierRecord[] | undefined,
    manager: EntityManager,
  ): Promise<AdminFeeRuleView>;

  listPromotions(manager?: EntityManager): Promise<AdminPromotionView[]>;
  findPromotionById(
    promotionId: string,
    manager?: EntityManager,
  ): Promise<AdminPromotionView | null>;
  createPromotion(
    fields: CreatePromotionFields,
    manager: EntityManager,
  ): Promise<AdminPromotionView>;
  updatePromotion(
    promotionId: string,
    fields: UpdatePromotionFields,
    manager: EntityManager,
  ): Promise<AdminPromotionView>;

  listLimitRules(manager?: EntityManager): Promise<LimitRuleRecord[]>;
  findLimitRuleByLevel(
    verificationLevel: VerificationLevel,
    manager?: EntityManager,
  ): Promise<LimitRuleRecord | null>;
  updateLimitRule(
    verificationLevel: VerificationLevel,
    fields: UpdateLimitRuleFields,
    manager: EntityManager,
  ): Promise<LimitRuleRecord>;
}
