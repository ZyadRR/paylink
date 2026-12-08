import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { ServiceType } from '../fee/domain/service-type.enum';
import type { LimitRuleRecord } from '../limit/domain/limit-rules.repository';
import { VerificationLevel } from '../limit/domain/verification-level.enum';
import {
  ADMIN_CONFIG_REPOSITORY,
  ADMIN_CONFIG_TX_RUNNER,
} from './admin-config.tokens';
import type {
  AdminConfigRepository,
  AdminConfigTransactionRunner,
  AdminFeeRuleView,
  AdminPromotionView,
} from './domain/admin-config.repository';
import type {
  CreatePromotionDto,
  DeactivatePromotionDto,
  UpdatePromotionDto,
} from './dto/promotion.dto';
import type { UpdateFeeRuleDto } from './dto/update-fee-rule.dto';
import type { UpdateLimitRuleDto } from './dto/update-limit-rule.dto';

@Injectable()
export class AdminConfigService {
  constructor(
    @Inject(ADMIN_CONFIG_REPOSITORY)
    private readonly repository: AdminConfigRepository,
    @Inject(ADMIN_CONFIG_TX_RUNNER)
    private readonly transactions: AdminConfigTransactionRunner,
    private readonly audit: AuditService,
  ) {}

  async listFeeRules(): Promise<AdminFeeRuleView[]> {
    void this.repository;
    void this.transactions;
    void this.audit;
    return [];
  }

  async updateFeeRule(
    serviceType: ServiceType,
    input: UpdateFeeRuleDto,
    actorUserId: string,
  ): Promise<AdminFeeRuleView> {
    void input;
    void actorUserId;
    return {
      ruleId: '0',
      serviceType,
      strategy: 'FIXED',
      fixedAmount: '0.00',
      percentage: null,
      minimumAmount: null,
      active: false,
      tiers: [],
    };
  }

  async listPromotions(): Promise<AdminPromotionView[]> {
    return [];
  }

  async createPromotion(
    input: CreatePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionView> {
    void actorUserId;
    return {
      promotionId: '0',
      serviceType: input.serviceType,
      feeAmount: '0.00',
      startDate: new Date(0),
      endDate: new Date(0),
      active: false,
    };
  }

  async updatePromotion(
    promotionId: string,
    input: UpdatePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionView> {
    void input;
    void actorUserId;
    return {
      promotionId,
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date(0),
      endDate: new Date(0),
      active: false,
    };
  }

  async deactivatePromotion(
    promotionId: string,
    input: DeactivatePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionView> {
    void input;
    void actorUserId;
    return {
      promotionId,
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date(0),
      endDate: new Date(0),
      active: true,
    };
  }

  async listLimitRules(): Promise<LimitRuleRecord[]> {
    return [];
  }

  async updateLimitRule(
    verificationLevel: VerificationLevel,
    input: UpdateLimitRuleDto,
    actorUserId: string,
  ): Promise<LimitRuleRecord> {
    void input;
    void actorUserId;
    return {
      verificationLevel,
      dailyLimit: '0.00',
      perPaymentMin: '0.00',
      perPaymentMax: '0.00',
      updatedAt: new Date(0),
    };
  }
}
