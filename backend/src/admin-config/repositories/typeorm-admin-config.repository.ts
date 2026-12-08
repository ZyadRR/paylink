import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import type {
  FeeStrategyKind,
  FeeTierRecord,
} from '../../fee/domain/fee-rules.repository';
import type { ServiceType } from '../../fee/domain/service-type.enum';
import { FeeRuleTier } from '../../fee/entities/fee-rule-tier.entity';
import { FeeRule } from '../../fee/entities/fee-rule.entity';
import { Promotion } from '../../fee/entities/promotion.entity';
import type { LimitRuleRecord } from '../../limit/domain/limit-rules.repository';
import type { VerificationLevel } from '../../limit/domain/verification-level.enum';
import { LimitRule } from '../../limit/entities/limit-rule.entity';
import type {
  AdminConfigRepository,
  AdminFeeRuleView,
  AdminPromotionView,
  CreatePromotionFields,
  UpdateFeeRuleFields,
  UpdateLimitRuleFields,
  UpdatePromotionFields,
} from '../domain/admin-config.repository';

@Injectable()
export class TypeOrmAdminConfigRepository implements AdminConfigRepository {
  constructor(
    @InjectRepository(FeeRule)
    private readonly feeRules: Repository<FeeRule>,
    @InjectRepository(FeeRuleTier)
    private readonly feeRuleTiers: Repository<FeeRuleTier>,
    @InjectRepository(Promotion)
    private readonly promotions: Repository<Promotion>,
    @InjectRepository(LimitRule)
    private readonly limitRules: Repository<LimitRule>,
  ) {}

  async listFeeRules(manager?: EntityManager): Promise<AdminFeeRuleView[]> {
    const ruleRepo = manager ? manager.getRepository(FeeRule) : this.feeRules;
    const tierRepo = manager
      ? manager.getRepository(FeeRuleTier)
      : this.feeRuleTiers;

    const rules = await ruleRepo.find({ order: { ruleId: 'ASC' } });
    const allTiers = await tierRepo
      .createQueryBuilder('tier')
      .orderBy('tier.rule_id', 'ASC')
      .addOrderBy('tier.up_to_amount', 'ASC', 'NULLS LAST')
      .getMany();

    const tiersByRule = new Map<string, FeeTierRecord[]>();
    for (const tier of allTiers) {
      const list = tiersByRule.get(tier.ruleId) ?? [];
      list.push({ upToAmount: tier.upToAmount, feeAmount: tier.feeAmount });
      tiersByRule.set(tier.ruleId, list);
    }

    return rules.map((rule) => this.toFeeRuleView(rule, tiersByRule.get(rule.ruleId) ?? []));
  }

  async findFeeRuleByService(
    serviceType: ServiceType,
    manager?: EntityManager,
  ): Promise<AdminFeeRuleView | null> {
    const ruleRepo = manager ? manager.getRepository(FeeRule) : this.feeRules;
    const tierRepo = manager
      ? manager.getRepository(FeeRuleTier)
      : this.feeRuleTiers;

    const rule = await ruleRepo.findOne({ where: { serviceType } });
    if (!rule) {
      return null;
    }

    const tiers = await tierRepo
      .createQueryBuilder('tier')
      .where('tier.rule_id = :ruleId', { ruleId: rule.ruleId })
      .orderBy('tier.up_to_amount', 'ASC', 'NULLS LAST')
      .getMany();

    return this.toFeeRuleView(
      rule,
      tiers.map((t) => ({ upToAmount: t.upToAmount, feeAmount: t.feeAmount })),
    );
  }

  async updateFeeRule(
    ruleId: string,
    strategy: FeeStrategyKind,
    fields: UpdateFeeRuleFields,
    tiers: FeeTierRecord[] | undefined,
    manager: EntityManager,
  ): Promise<AdminFeeRuleView> {
    const ruleRepo = manager.getRepository(FeeRule);
    const tierRepo = manager.getRepository(FeeRuleTier);

    const rule = await ruleRepo.findOne({ where: { ruleId } });
    if (!rule) {
      throw new NotFoundException('Fee rule not found');
    }

    if (fields.fixedAmount !== undefined) {
      rule.fixedAmount = fields.fixedAmount;
    }
    if (fields.percentage !== undefined) {
      rule.percentage = fields.percentage;
    }
    if (fields.minimumAmount !== undefined) {
      rule.minimumAmount = fields.minimumAmount;
    }
    if (fields.active !== undefined) {
      rule.active = fields.active;
    }

    const savedRule = await ruleRepo.save(rule);

    let resultTiers: FeeTierRecord[] = [];
    if (strategy === 'TIERED' && tiers !== undefined) {
      await tierRepo.delete({ ruleId });
      const entities = tiers.map((tier) =>
        tierRepo.create({
          ruleId,
          upToAmount: tier.upToAmount,
          feeAmount: tier.feeAmount,
        }),
      );
      const savedTiers = await tierRepo.save(entities);
      resultTiers = savedTiers.map((t) => ({
        upToAmount: t.upToAmount,
        feeAmount: t.feeAmount,
      }));
    } else if (strategy === 'TIERED') {
      const existingTiers = await tierRepo
        .createQueryBuilder('tier')
        .where('tier.rule_id = :ruleId', { ruleId })
        .orderBy('tier.up_to_amount', 'ASC', 'NULLS LAST')
        .getMany();
      resultTiers = existingTiers.map((t) => ({
        upToAmount: t.upToAmount,
        feeAmount: t.feeAmount,
      }));
    }

    return this.toFeeRuleView(savedRule, resultTiers);
  }

  async listPromotions(
    manager?: EntityManager,
  ): Promise<AdminPromotionView[]> {
    const repo = manager ? manager.getRepository(Promotion) : this.promotions;
    const rows = await repo.find({ order: { promotionId: 'ASC' } });
    return rows.map((row) => this.toPromotionView(row));
  }

  async findPromotionById(
    promotionId: string,
    manager?: EntityManager,
  ): Promise<AdminPromotionView | null> {
    const repo = manager ? manager.getRepository(Promotion) : this.promotions;
    const row = await repo.findOne({ where: { promotionId } });
    return row ? this.toPromotionView(row) : null;
  }

  async createPromotion(
    fields: CreatePromotionFields,
    manager: EntityManager,
  ): Promise<AdminPromotionView> {
    const repo = manager.getRepository(Promotion);
    const entity = repo.create({
      serviceType: fields.serviceType,
      feeAmount: fields.feeAmount,
      startDate: fields.startDate,
      endDate: fields.endDate,
      active: fields.active,
    });
    const saved = await repo.save(entity);
    return this.toPromotionView(saved);
  }

  async updatePromotion(
    promotionId: string,
    fields: UpdatePromotionFields,
    manager: EntityManager,
  ): Promise<AdminPromotionView> {
    const repo = manager.getRepository(Promotion);
    const row = await repo.findOne({ where: { promotionId } });
    if (!row) {
      throw new NotFoundException('Promotion not found');
    }
    if (fields.serviceType !== undefined) {
      row.serviceType = fields.serviceType;
    }
    if (fields.feeAmount !== undefined) {
      row.feeAmount = fields.feeAmount;
    }
    if (fields.startDate !== undefined) {
      row.startDate = fields.startDate;
    }
    if (fields.endDate !== undefined) {
      row.endDate = fields.endDate;
    }
    if (fields.active !== undefined) {
      row.active = fields.active;
    }
    const saved = await repo.save(row);
    return this.toPromotionView(saved);
  }

  async listLimitRules(manager?: EntityManager): Promise<LimitRuleRecord[]> {
    const repo = manager ? manager.getRepository(LimitRule) : this.limitRules;
    const rows = await repo.find({ order: { verificationLevel: 'ASC' } });
    return rows.map((row) => this.toLimitRuleRecord(row));
  }

  async findLimitRuleByLevel(
    verificationLevel: VerificationLevel,
    manager?: EntityManager,
  ): Promise<LimitRuleRecord | null> {
    const repo = manager ? manager.getRepository(LimitRule) : this.limitRules;
    const row = await repo.findOne({ where: { verificationLevel } });
    return row ? this.toLimitRuleRecord(row) : null;
  }

  async updateLimitRule(
    verificationLevel: VerificationLevel,
    fields: UpdateLimitRuleFields,
    manager: EntityManager,
  ): Promise<LimitRuleRecord> {
    const repo = manager.getRepository(LimitRule);
    const row = await repo.findOne({ where: { verificationLevel } });
    if (!row) {
      throw new NotFoundException('Limit rule not found');
    }
    if (fields.dailyLimit !== undefined) {
      row.dailyLimit = fields.dailyLimit;
    }
    if (fields.perPaymentMin !== undefined) {
      row.perPaymentMin = fields.perPaymentMin;
    }
    if (fields.perPaymentMax !== undefined) {
      row.perPaymentMax = fields.perPaymentMax;
    }
    const saved = await repo.save(row);
    return this.toLimitRuleRecord(saved);
  }

  private toFeeRuleView(
    rule: FeeRule,
    tiers: FeeTierRecord[],
  ): AdminFeeRuleView {
    return {
      ruleId: rule.ruleId,
      serviceType: rule.serviceType,
      strategy: rule.strategy,
      fixedAmount: rule.fixedAmount,
      percentage: rule.percentage,
      minimumAmount: rule.minimumAmount,
      active: rule.active,
      tiers,
    };
  }

  private toPromotionView(row: Promotion): AdminPromotionView {
    return {
      promotionId: row.promotionId,
      serviceType: row.serviceType,
      feeAmount: row.feeAmount,
      startDate: row.startDate,
      endDate: row.endDate,
      active: row.active,
    };
  }

  private toLimitRuleRecord(row: LimitRule): LimitRuleRecord {
    return {
      verificationLevel: row.verificationLevel,
      dailyLimit: row.dailyLimit,
      perPaymentMin: row.perPaymentMin,
      perPaymentMax: row.perPaymentMax,
      updatedAt: row.updatedAt,
    };
  }
}
