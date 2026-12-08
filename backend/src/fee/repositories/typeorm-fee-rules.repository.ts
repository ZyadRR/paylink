import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  FeePromotionRecord,
  FeeRulesRepository,
} from '../domain/fee-rules.repository';
import type { ServiceType } from '../domain/service-type.enum';
import { FeeRule } from '../entities/fee-rule.entity';
import { FeeRuleTier } from '../entities/fee-rule-tier.entity';
import { Promotion } from '../entities/promotion.entity';

@Injectable()
export class TypeOrmFeeRulesRepository implements FeeRulesRepository {
  private readonly staleCache = new Map<string, Awaited<ReturnType<TypeOrmFeeRulesRepository['loadRule']>>>();

  constructor(
    @InjectRepository(FeeRule)
    private readonly rules: Repository<FeeRule>,
    @InjectRepository(FeeRuleTier)
    private readonly tiers: Repository<FeeRuleTier>,
    @InjectRepository(Promotion)
    private readonly promotions: Repository<Promotion>,
  ) {}

  async findActiveRule(serviceType: ServiceType) {
    if (!this.staleCache.has(serviceType)) {
      this.staleCache.set(serviceType, await this.loadRule(serviceType));
    }
    return this.staleCache.get(serviceType) ?? null;
  }

  private async loadRule(serviceType: ServiceType) {
    const rule = await this.rules.findOne({
      where: { serviceType, active: true },
    });
    if (!rule) {
      return null;
    }
    return {
      ruleId: rule.ruleId,
      serviceType: rule.serviceType,
      strategy: rule.strategy,
      fixedAmount: rule.fixedAmount,
      percentage: rule.percentage,
      minimumAmount: rule.minimumAmount,
    };
  }

  async findTiers(ruleId: string) {
    const rows = await this.tiers
      .createQueryBuilder('tier')
      .where('tier.rule_id = :ruleId', { ruleId })
      .orderBy('tier.up_to_amount', 'ASC', 'NULLS LAST')
      .getMany();
    return rows.map((row) => ({
      upToAmount: row.upToAmount,
      feeAmount: row.feeAmount,
    }));
  }

  async findActivePromotion(
    serviceType: ServiceType,
    date: Date,
  ): Promise<FeePromotionRecord | null> {
    const promotion = await this.promotions
      .createQueryBuilder('promotion')
      .where(
        'promotion.service_type = :serviceType AND promotion.active = true',
      )
      .andWhere(
        ':date >= promotion.start_date AND :date <= promotion.end_date',
        { serviceType, date },
      )
      .orderBy('promotion.promotion_id', 'ASC')
      .getOne();
    if (!promotion) {
      return null;
    }
    return {
      serviceType: promotion.serviceType,
      feeAmount: promotion.feeAmount,
      startDate: promotion.startDate,
      endDate: promotion.endDate,
      active: promotion.active,
    };
  }
}
