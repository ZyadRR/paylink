import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import type { FeeTierRecord } from '../fee/domain/fee-rules.repository';
import { ServiceType } from '../fee/domain/service-type.enum';
import type { LimitRuleRecord } from '../limit/domain/limit-rules.repository';
import { VerificationLevel } from '../limit/domain/verification-level.enum';
import { formatMoney } from '../wallet/domain/money';
import {
  ADMIN_CONFIG_REPOSITORY,
  ADMIN_CONFIG_TX_RUNNER,
} from './admin-config.tokens';
import type {
  AdminConfigRepository,
  AdminConfigTransactionRunner,
  AdminFeeRuleView,
  AdminPromotionView,
  UpdateFeeRuleFields,
  UpdateLimitRuleFields,
  UpdatePromotionFields,
} from './domain/admin-config.repository';
import type {
  CreatePromotionDto,
  DeactivatePromotionDto,
  UpdatePromotionDto,
} from './dto/promotion.dto';
import type {
  FeeTierInputDto,
  UpdateFeeRuleDto,
} from './dto/update-fee-rule.dto';
import type { UpdateLimitRuleDto } from './dto/update-limit-rule.dto';

const VALID_SERVICES = new Set<string>(Object.values(ServiceType));
const VALID_LEVELS = new Set<string>(Object.values(VerificationLevel));
const MAX_MONEY = new Decimal('10000000000');

@Injectable()
export class AdminConfigService {
  constructor(
    @Inject(ADMIN_CONFIG_REPOSITORY)
    private readonly repository: AdminConfigRepository,
    @Inject(ADMIN_CONFIG_TX_RUNNER)
    private readonly transactions: AdminConfigTransactionRunner,
    private readonly audit: AuditService,
  ) {}

  listFeeRules(): Promise<AdminFeeRuleView[]> {
    return this.repository.listFeeRules();
  }

  async updateFeeRule(
    serviceType: ServiceType,
    input: UpdateFeeRuleDto,
    actorUserId: string,
  ): Promise<AdminFeeRuleView> {
    this.assertServiceType(serviceType);
    if ('strategy' in (input as Record<string, unknown>)) {
      throw new BadRequestException('Fee rule strategy cannot be changed');
    }

    return this.transactions.run(async (manager) => {
      const existing = await this.repository.findFeeRuleByService(
        serviceType,
        manager,
      );
      if (!existing) {
        throw new NotFoundException(`Fee rule not found for ${serviceType}`);
      }

      const { fields, tiers } = this.validateFeeRuleUpdate(existing, input);
      const updated = await this.repository.updateFeeRule(
        existing.ruleId,
        existing.strategy,
        fields,
        tiers,
        manager,
      );

      await this.audit.record(
        {
          actorUserId,
          action: 'FEE_RULE_UPDATED',
          entityType: 'fee_rule',
          entityId: existing.ruleId,
          reason: input.reason ?? null,
          before: this.feeRuleAuditSnapshot(existing),
          after: this.feeRuleAuditSnapshot(updated),
        },
        manager,
      );

      return updated;
    });
  }

  listPromotions(): Promise<AdminPromotionView[]> {
    return this.repository.listPromotions();
  }

  async createPromotion(
    input: CreatePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionView> {
    this.assertServiceType(input.serviceType);
    const feeAmount = this.parseMoney(input.feeAmount, 'feeAmount', false);
    const startDate = this.parseDate(input.startDate, 'startDate');
    const endDate = this.parseDate(input.endDate, 'endDate');
    if (endDate.getTime() < startDate.getTime()) {
      throw new BadRequestException('endDate must be >= startDate');
    }

    return this.transactions.run(async (manager) => {
      const created = await this.repository.createPromotion(
        {
          serviceType: input.serviceType,
          feeAmount,
          startDate,
          endDate,
          active: input.active ?? true,
        },
        manager,
      );

      await this.audit.record(
        {
          actorUserId,
          action: 'PROMOTION_CREATED',
          entityType: 'promotion',
          entityId: created.promotionId,
          reason: input.reason ?? null,
          before: null,
          after: this.promotionAuditSnapshot(created),
        },
        manager,
      );

      return created;
    });
  }

  async updatePromotion(
    promotionId: string,
    input: UpdatePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionView> {
    const id = this.assertPositiveId(promotionId, 'promotionId');
    if (input.serviceType !== undefined) {
      this.assertServiceType(input.serviceType);
    }

    const fields: UpdatePromotionFields = {};
    if (input.serviceType !== undefined) {
      fields.serviceType = input.serviceType;
    }
    if (input.feeAmount !== undefined) {
      fields.feeAmount = this.parseMoney(input.feeAmount, 'feeAmount', false);
    }
    if (input.startDate !== undefined) {
      fields.startDate = this.parseDate(input.startDate, 'startDate');
    }
    if (input.endDate !== undefined) {
      fields.endDate = this.parseDate(input.endDate, 'endDate');
    }
    if (input.active !== undefined) {
      fields.active = input.active;
    }
    if (Object.keys(fields).length === 0) {
      throw new BadRequestException('At least one field to update is required');
    }

    return this.transactions.run(async (manager) => {
      const existing = await this.repository.findPromotionById(id, manager);
      if (!existing) {
        throw new NotFoundException(`Promotion ${id} not found`);
      }

      const nextStart = fields.startDate ?? existing.startDate;
      const nextEnd = fields.endDate ?? existing.endDate;
      if (nextEnd.getTime() < nextStart.getTime()) {
        throw new BadRequestException('endDate must be >= startDate');
      }

      const updated = await this.repository.updatePromotion(id, fields, manager);

      await this.audit.record(
        {
          actorUserId,
          action: 'PROMOTION_UPDATED',
          entityType: 'promotion',
          entityId: id,
          reason: input.reason ?? null,
          before: this.promotionAuditSnapshot(existing),
          after: this.promotionAuditSnapshot(updated),
        },
        manager,
      );

      return updated;
    });
  }

  async deactivatePromotion(
    promotionId: string,
    input: DeactivatePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionView> {
    const id = this.assertPositiveId(promotionId, 'promotionId');

    return this.transactions.run(async (manager) => {
      const existing = await this.repository.findPromotionById(id, manager);
      if (!existing) {
        throw new NotFoundException(`Promotion ${id} not found`);
      }

      const updated = await this.repository.updatePromotion(
        id,
        { active: false },
        manager,
      );

      await this.audit.record(
        {
          actorUserId,
          action: 'PROMOTION_DEACTIVATED',
          entityType: 'promotion',
          entityId: id,
          reason: input.reason ?? null,
          before: this.promotionAuditSnapshot(existing),
          after: this.promotionAuditSnapshot(updated),
        },
        manager,
      );

      return updated;
    });
  }

  listLimitRules(): Promise<LimitRuleRecord[]> {
    return this.repository.listLimitRules();
  }

  async updateLimitRule(
    verificationLevel: VerificationLevel,
    input: UpdateLimitRuleDto,
    actorUserId: string,
  ): Promise<LimitRuleRecord> {
    if (
      typeof verificationLevel !== 'string' ||
      !VALID_LEVELS.has(verificationLevel)
    ) {
      throw new BadRequestException(
        'verificationLevel must be BASIC or VERIFIED',
      );
    }

    const fields: UpdateLimitRuleFields = {};
    if (input.dailyLimit !== undefined) {
      fields.dailyLimit = this.parseMoney(input.dailyLimit, 'dailyLimit', true);
    }
    if (input.perPaymentMin !== undefined) {
      fields.perPaymentMin = this.parseMoney(
        input.perPaymentMin,
        'perPaymentMin',
        true,
      );
    }
    if (input.perPaymentMax !== undefined) {
      fields.perPaymentMax = this.parseMoney(
        input.perPaymentMax,
        'perPaymentMax',
        true,
      );
    }
    if (Object.keys(fields).length === 0) {
      throw new BadRequestException('At least one field to update is required');
    }

    return this.transactions.run(async (manager) => {
      const existing = await this.repository.findLimitRuleByLevel(
        verificationLevel,
        manager,
      );
      if (!existing) {
        throw new NotFoundException(
          `Limit rule not found for ${verificationLevel}`,
        );
      }

      const nextMin = new Decimal(fields.perPaymentMin ?? existing.perPaymentMin);
      const nextMax = new Decimal(fields.perPaymentMax ?? existing.perPaymentMax);
      if (nextMax.lessThan(nextMin)) {
        throw new BadRequestException(
          'perPaymentMax must be greater than or equal to perPaymentMin',
        );
      }

      const updated = await this.repository.updateLimitRule(
        verificationLevel,
        fields,
        manager,
      );

      await this.audit.record(
        {
          actorUserId,
          action: 'LIMIT_RULE_UPDATED',
          entityType: 'limit_rule',
          entityId: verificationLevel,
          reason: input.reason ?? null,
          before: this.limitRuleAuditSnapshot(existing),
          after: this.limitRuleAuditSnapshot(updated),
        },
        manager,
      );

      return updated;
    });
  }

  private validateFeeRuleUpdate(
    existing: AdminFeeRuleView,
    input: UpdateFeeRuleDto,
  ): { fields: UpdateFeeRuleFields; tiers?: FeeTierRecord[] } {
    const fields: UpdateFeeRuleFields = {};
    if (input.active !== undefined) {
      fields.active = input.active;
    }

    if (existing.strategy === 'FIXED') {
      if (
        input.percentage !== undefined ||
        input.minimumAmount !== undefined ||
        input.tiers !== undefined
      ) {
        throw new BadRequestException(
          'FIXED fee rule only accepts fixedAmount and active',
        );
      }
      if (input.fixedAmount !== undefined) {
        fields.fixedAmount = this.parseMoney(
          input.fixedAmount,
          'fixedAmount',
          false,
        );
      }
      if (Object.keys(fields).length === 0) {
        throw new BadRequestException('At least one field to update is required');
      }
      return { fields };
    }

    if (existing.strategy === 'PERCENTAGE_MINIMUM') {
      if (input.fixedAmount !== undefined || input.tiers !== undefined) {
        throw new BadRequestException(
          'PERCENTAGE_MINIMUM fee rule only accepts percentage, minimumAmount and active',
        );
      }
      if (input.percentage !== undefined) {
        fields.percentage = this.parsePercentage(input.percentage);
      }
      if (input.minimumAmount !== undefined) {
        fields.minimumAmount = this.parseMoney(
          input.minimumAmount,
          'minimumAmount',
          false,
        );
      }
      if (Object.keys(fields).length === 0) {
        throw new BadRequestException('At least one field to update is required');
      }
      return { fields };
    }

    if (existing.strategy === 'TIERED') {
      if (
        input.fixedAmount !== undefined ||
        input.percentage !== undefined ||
        input.minimumAmount !== undefined
      ) {
        throw new BadRequestException(
          'TIERED fee rule only accepts tiers and active',
        );
      }
      const tiers =
        input.tiers !== undefined ? this.normalizeTiers(input.tiers) : undefined;
      if (tiers === undefined && Object.keys(fields).length === 0) {
        throw new BadRequestException('At least one field to update is required');
      }
      return { fields, tiers };
    }

    throw new BadRequestException(
      `Unsupported fee strategy ${String(existing.strategy)}`,
    );
  }

  private normalizeTiers(tiers: FeeTierInputDto[]): FeeTierRecord[] {
    if (!Array.isArray(tiers) || tiers.length === 0) {
      throw new BadRequestException('tiers must be a non-empty array');
    }

    const normalized: FeeTierRecord[] = [];
    let previousUpTo: Decimal | null = null;
    let seenNullTier = false;

    for (const tier of tiers) {
      if (seenNullTier) {
        throw new BadRequestException(
          'Catch-all tier with null upToAmount must be the final tier',
        );
      }

      const feeAmount = this.parseMoney(tier.feeAmount, 'feeAmount', false);
      if (tier.upToAmount === null) {
        seenNullTier = true;
        normalized.push({ upToAmount: null, feeAmount });
        continue;
      }

      const upToFormatted = this.parseMoney(tier.upToAmount, 'upToAmount', true);
      const upToValue = new Decimal(upToFormatted);
      if (previousUpTo !== null && !upToValue.greaterThan(previousUpTo)) {
        throw new BadRequestException(
          'tiers must be in strictly ascending order of upToAmount',
        );
      }
      previousUpTo = upToValue;
      normalized.push({ upToAmount: upToFormatted, feeAmount });
    }

    return normalized;
  }

  private assertServiceType(serviceType: ServiceType): void {
    if (typeof serviceType !== 'string' || !VALID_SERVICES.has(serviceType)) {
      throw new BadRequestException(`Unknown service key: ${String(serviceType)}`);
    }
  }

  private assertPositiveId(value: string, field: string): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!/^[1-9]\d*$/.test(trimmed)) {
      throw new BadRequestException(`${field} must be a positive integer`);
    }
    return trimmed;
  }

  private parseMoney(
    raw: string,
    field: string,
    strictlyPositive: boolean,
  ): string {
    if (typeof raw !== 'string') {
      throw new BadRequestException(`${field} must be a string`);
    }
    let parsed: Decimal;
    try {
      parsed = new Decimal(raw.trim());
    } catch {
      throw new BadRequestException(`${field} must be a valid decimal string`);
    }
    if (!parsed.isFinite()) {
      throw new BadRequestException(`${field} must be finite`);
    }
    if (parsed.decimalPlaces() > 2) {
      throw new BadRequestException(
        `${field} must have at most 2 decimal places`,
      );
    }
    if (
      strictlyPositive ? parsed.lessThanOrEqualTo(0) : parsed.isNegative()
    ) {
      throw new BadRequestException(
        strictlyPositive
          ? `${field} must be greater than zero`
          : `${field} must not be negative`,
      );
    }
    if (parsed.greaterThanOrEqualTo(MAX_MONEY)) {
      throw new BadRequestException(`${field} is too large`);
    }
    return formatMoney(parsed);
  }

  private parsePercentage(raw: string): string {
    if (typeof raw !== 'string') {
      throw new BadRequestException('percentage must be a string');
    }
    let parsed: Decimal;
    try {
      parsed = new Decimal(raw.trim());
    } catch {
      throw new BadRequestException('percentage must be a valid decimal string');
    }
    if (!parsed.isFinite()) {
      throw new BadRequestException('percentage must be finite');
    }
    if (parsed.decimalPlaces() > 4) {
      throw new BadRequestException(
        'percentage must have at most 4 decimal places',
      );
    }
    if (parsed.isNegative() || parsed.greaterThan(1)) {
      throw new BadRequestException('percentage must be between 0 and 1');
    }
    return parsed.toFixed(4);
  }

  private parseDate(raw: string, field: string): Date {
    const parsed = new Date(raw);
    if (typeof raw !== 'string' || Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${field} must be a valid ISO date`);
    }
    return parsed;
  }

  private feeRuleAuditSnapshot(rule: AdminFeeRuleView): Record<string, unknown> {
    return {
      ruleId: rule.ruleId,
      serviceType: rule.serviceType,
      strategy: rule.strategy,
      fixedAmount: rule.fixedAmount,
      percentage: rule.percentage,
      minimumAmount: rule.minimumAmount,
      active: rule.active,
      tiers: rule.tiers,
    };
  }

  private promotionAuditSnapshot(
    promo: AdminPromotionView,
  ): Record<string, unknown> {
    return {
      promotionId: promo.promotionId,
      serviceType: promo.serviceType,
      feeAmount: promo.feeAmount,
      startDate: promo.startDate.toISOString(),
      endDate: promo.endDate.toISOString(),
      active: promo.active,
    };
  }

  private limitRuleAuditSnapshot(rule: LimitRuleRecord): Record<string, unknown> {
    return {
      verificationLevel: rule.verificationLevel,
      dailyLimit: rule.dailyLimit,
      perPaymentMin: rule.perPaymentMin,
      perPaymentMax: rule.perPaymentMax,
    };
  }
}
