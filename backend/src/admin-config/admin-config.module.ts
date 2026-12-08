import { Module } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { ServiceType } from '../fee/domain/service-type.enum';
import { AdminConfigService } from './admin-config.service';
import {
  ADMIN_CONFIG_REPOSITORY,
  ADMIN_CONFIG_TX_RUNNER,
} from './admin-config.tokens';
import type {
  AdminConfigRepository,
  AdminConfigTransactionRunner,
} from './domain/admin-config.repository';

const stubTxRunner: AdminConfigTransactionRunner = {
  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return work({} as EntityManager);
  },
};

const stubAdminConfigRepository: AdminConfigRepository = {
  async listFeeRules() {
    return [];
  },
  async findFeeRuleByService() {
    return null;
  },
  async updateFeeRule(ruleId, strategy, fields, tiers) {
    void fields;
    return {
      ruleId,
      serviceType: ServiceType.ELECTRICITY,
      strategy,
      fixedAmount: '0.00',
      percentage: null,
      minimumAmount: null,
      active: false,
      tiers: tiers ?? [],
    };
  },
  async listPromotions() {
    return [];
  },
  async findPromotionById() {
    return null;
  },
  async createPromotion(fields) {
    return { promotionId: '0', ...fields };
  },
  async updatePromotion(promotionId, fields) {
    return {
      promotionId,
      serviceType: fields.serviceType ?? ServiceType.ELECTRICITY,
      feeAmount: fields.feeAmount ?? '0.00',
      startDate: fields.startDate ?? new Date(0),
      endDate: fields.endDate ?? new Date(0),
      active: fields.active ?? false,
    };
  },
  async listLimitRules() {
    return [];
  },
  async findLimitRuleByLevel() {
    return null;
  },
  async updateLimitRule(verificationLevel) {
    return {
      verificationLevel,
      dailyLimit: '0.00',
      perPaymentMin: '0.00',
      perPaymentMax: '0.00',
      updatedAt: new Date(0),
    };
  },
};

@Module({
  imports: [AuditModule, AuthModule],
  providers: [
    AdminConfigService,
    { provide: ADMIN_CONFIG_REPOSITORY, useValue: stubAdminConfigRepository },
    { provide: ADMIN_CONFIG_TX_RUNNER, useValue: stubTxRunner },
  ],
  exports: [AdminConfigService],
})
export class AdminConfigModule {}
