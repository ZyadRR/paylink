import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import type {
  AuditLogRecord,
  AuditRepository,
  RecordAuditInput,
} from '../audit/domain/audit.repository';
import type { FeeTierRecord } from '../fee/domain/fee-rules.repository';
import { ServiceType } from '../fee/domain/service-type.enum';
import type { LimitRuleRecord } from '../limit/domain/limit-rules.repository';
import { VerificationLevel } from '../limit/domain/verification-level.enum';
import { AdminConfigService } from './admin-config.service';
import type {
  AdminConfigRepository,
  AdminConfigTransactionRunner,
  AdminFeeRuleView,
  AdminPromotionView,
  CreatePromotionFields,
  UpdateFeeRuleFields,
  UpdateLimitRuleFields,
  UpdatePromotionFields,
} from './domain/admin-config.repository';

class InMemoryAdminConfigRepository implements AdminConfigRepository {
  feeRules = new Map<ServiceType, AdminFeeRuleView>([
    [
      ServiceType.ELECTRICITY,
      {
        ruleId: '1',
        serviceType: ServiceType.ELECTRICITY,
        strategy: 'FIXED',
        fixedAmount: '2.50',
        percentage: null,
        minimumAmount: null,
        active: true,
        tiers: [],
      },
    ],
    [
      ServiceType.MOBILE_TOPUP,
      {
        ruleId: '3',
        serviceType: ServiceType.MOBILE_TOPUP,
        strategy: 'PERCENTAGE_MINIMUM',
        fixedAmount: null,
        percentage: '0.0150',
        minimumAmount: '1.00',
        active: true,
        tiers: [],
      },
    ],
    [
      ServiceType.INTERNET,
      {
        ruleId: '4',
        serviceType: ServiceType.INTERNET,
        strategy: 'TIERED',
        fixedAmount: null,
        percentage: null,
        minimumAmount: null,
        active: true,
        tiers: [
          { upToAmount: '200.00', feeAmount: '2.00' },
          { upToAmount: null, feeAmount: '4.00' },
        ],
      },
    ],
  ]);

  promotions = new Map<string, AdminPromotionView>();
  limitRules = new Map<VerificationLevel, LimitRuleRecord>([
    [
      VerificationLevel.BASIC,
      {
        verificationLevel: VerificationLevel.BASIC,
        dailyLimit: '5000.00',
        perPaymentMin: '5.00',
        perPaymentMax: '10000.00',
        updatedAt: new Date('2026-12-08T00:00:00Z'),
      },
    ],
  ]);

  private promoSeq = 0;

  async listFeeRules() {
    return Array.from(this.feeRules.values());
  }

  async findFeeRuleByService(serviceType: ServiceType) {
    const rule = this.feeRules.get(serviceType);
    return rule ? structuredClone(rule) : null;
  }

  async updateFeeRule(
    ruleId: string,
    strategy: AdminFeeRuleView['strategy'],
    fields: UpdateFeeRuleFields,
    tiers: FeeTierRecord[] | undefined,
  ) {
    const found = Array.from(this.feeRules.values()).find(
      (r) => r.ruleId === ruleId,
    );
    if (!found) {
      throw new NotFoundException('Fee rule not found');
    }
    const updated: AdminFeeRuleView = {
      ...found,
      strategy,
      fixedAmount:
        fields.fixedAmount !== undefined ? fields.fixedAmount : found.fixedAmount,
      percentage:
        fields.percentage !== undefined ? fields.percentage : found.percentage,
      minimumAmount:
        fields.minimumAmount !== undefined
          ? fields.minimumAmount
          : found.minimumAmount,
      active: fields.active !== undefined ? fields.active : found.active,
      tiers: tiers !== undefined ? structuredClone(tiers) : found.tiers,
    };
    this.feeRules.set(found.serviceType, updated);
    return structuredClone(updated);
  }

  async listPromotions() {
    return Array.from(this.promotions.values());
  }

  async findPromotionById(promotionId: string) {
    const promo = this.promotions.get(promotionId);
    return promo ? { ...promo } : null;
  }

  async createPromotion(fields: CreatePromotionFields) {
    this.promoSeq += 1;
    const created: AdminPromotionView = {
      promotionId: String(this.promoSeq),
      ...fields,
    };
    this.promotions.set(created.promotionId, created);
    return { ...created };
  }

  async updatePromotion(promotionId: string, fields: UpdatePromotionFields) {
    const existing = this.promotions.get(promotionId);
    if (!existing) {
      throw new NotFoundException('Promotion not found');
    }
    const updated: AdminPromotionView = {
      ...existing,
      ...fields,
    };
    this.promotions.set(promotionId, updated);
    return { ...updated };
  }

  async listLimitRules() {
    return Array.from(this.limitRules.values());
  }

  async findLimitRuleByLevel(verificationLevel: VerificationLevel) {
    const rule = this.limitRules.get(verificationLevel);
    return rule ? { ...rule } : null;
  }

  async updateLimitRule(
    verificationLevel: VerificationLevel,
    fields: UpdateLimitRuleFields,
  ) {
    const existing = this.limitRules.get(verificationLevel);
    if (!existing) {
      throw new NotFoundException('Limit rule not found');
    }
    const updated: LimitRuleRecord = {
      ...existing,
      ...fields,
      updatedAt: new Date('2026-12-08T12:00:00Z'),
    };
    this.limitRules.set(verificationLevel, updated);
    return { ...updated };
  }
}

class InMemoryAuditRepository implements AuditRepository {
  records: AuditLogRecord[] = [];
  failNext = false;

  async insert(input: RecordAuditInput): Promise<AuditLogRecord> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated audit insert failure');
    }
    const record: AuditLogRecord = {
      id: String(this.records.length + 1),
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
      createdAt: new Date('2026-12-08T12:00:00Z'),
    };
    this.records.push(record);
    return record;
  }
}

class RollbackableTxRunner implements AdminConfigTransactionRunner {
  constructor(private readonly repo: InMemoryAdminConfigRepository) {}

  async run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const feeBackup = structuredClone(this.repo.feeRules);
    const promoBackup = structuredClone(this.repo.promotions);
    const limitBackup = structuredClone(this.repo.limitRules);
    try {
      return await work({} as EntityManager);
    } catch (error) {
      this.repo.feeRules = feeBackup;
      this.repo.promotions = promoBackup;
      this.repo.limitRules = limitBackup;
      throw error;
    }
  }
}

describe('AdminConfigService', () => {
  let repo: InMemoryAdminConfigRepository;
  let auditRepo: InMemoryAuditRepository;
  let service: AdminConfigService;

  beforeEach(() => {
    repo = new InMemoryAdminConfigRepository();
    auditRepo = new InMemoryAuditRepository();
    const auditService = new AuditService(auditRepo);
    service = new AdminConfigService(
      repo,
      new RollbackableTxRunner(repo),
      auditService,
    );
  });

  it('lists fee rules and updates FIXED, PERCENTAGE_MINIMUM and TIERED rules with audit rows', async () => {
    await expect(service.listFeeRules()).resolves.toHaveLength(3);

    const fixed = await service.updateFeeRule(
      ServiceType.ELECTRICITY,
      { fixedAmount: '3.5', reason: 'Tariff hike' },
      '99',
    );
    expect(fixed.fixedAmount).toBe('3.50');
    expect(auditRepo.records[0]).toMatchObject({
      actorUserId: '99',
      action: 'FEE_RULE_UPDATED',
      entityType: 'fee_rule',
      entityId: '1',
      reason: 'Tariff hike',
      before: expect.objectContaining({ fixedAmount: '2.50' }),
      after: expect.objectContaining({ fixedAmount: '3.50' }),
    });

    const pct = await service.updateFeeRule(
      ServiceType.MOBILE_TOPUP,
      { percentage: '0.02', minimumAmount: '1.50' },
      '99',
    );
    expect(pct.percentage).toBe('0.0200');
    expect(pct.minimumAmount).toBe('1.50');

    const tiered = await service.updateFeeRule(
      ServiceType.INTERNET,
      {
        tiers: [
          { upToAmount: '100', feeAmount: '1.50' },
          { upToAmount: '300.00', feeAmount: '3.00' },
          { upToAmount: null, feeAmount: '5.00' },
        ],
      },
      '99',
    );
    expect(tiered.tiers).toEqual([
      { upToAmount: '100.00', feeAmount: '1.50' },
      { upToAmount: '300.00', feeAmount: '3.00' },
      { upToAmount: null, feeAmount: '5.00' },
    ]);
  });

  it('rejects invalid fee rule updates, strategy switches and non-ascending tiers', async () => {
    await expect(
      service.updateFeeRule(
        ServiceType.ELECTRICITY,
        { fixedAmount: '3.00', strategy: 'TIERED' } as never,
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.ELECTRICITY,
        { fixedAmount: '-1.00' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.ELECTRICITY,
        { percentage: '0.02' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.MOBILE_TOPUP,
        { percentage: '1.50', minimumAmount: '1.00' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.INTERNET,
        {
          tiers: [
            { upToAmount: '200.00', feeAmount: '2.00' },
            { upToAmount: '200.00', feeAmount: '4.00' },
          ],
        },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.INTERNET,
        {
          tiers: [
            { upToAmount: null, feeAmount: '4.00' },
            { upToAmount: '200.00', feeAmount: '2.00' },
          ],
        },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule('UNKNOWN' as ServiceType, { fixedAmount: '1.00' }, '99'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rolls back config change if audit insert fails', async () => {
    auditRepo.failNext = true;

    await expect(
      service.updateFeeRule(
        ServiceType.ELECTRICITY,
        { fixedAmount: '9.99' },
        '99',
      ),
    ).rejects.toThrow('simulated audit insert failure');

    expect(repo.feeRules.get(ServiceType.ELECTRICITY)?.fixedAmount).toBe(
      '2.50',
    );
  });

  it('creates, updates, lists and deactivates promotions with window validation and audit', async () => {
    const created = await service.createPromotion(
      {
        serviceType: ServiceType.ELECTRICITY,
        feeAmount: '0.00',
        startDate: '2026-06-01T00:00:00Z',
        endDate: '2026-06-30T23:59:59Z',
        reason: 'June waiver',
      },
      '99',
    );
    expect(created.promotionId).toBe('1');
    expect(created.active).toBe(true);

    const updated = await service.updatePromotion(
      '1',
      { feeAmount: '0.50', endDate: '2026-07-15T23:59:59Z' },
      '99',
    );
    expect(updated.feeAmount).toBe('0.50');

    const deactivated = await service.deactivatePromotion(
      '1',
      { reason: 'Ended' },
      '99',
    );
    expect(deactivated.active).toBe(false);
    expect(auditRepo.records.map((r) => r.action)).toEqual([
      'PROMOTION_CREATED',
      'PROMOTION_UPDATED',
      'PROMOTION_DEACTIVATED',
    ]);

    await expect(
      service.createPromotion(
        {
          serviceType: ServiceType.WATER,
          feeAmount: '0.00',
          startDate: '2026-07-01T00:00:00Z',
          endDate: '2026-06-01T00:00:00Z',
        },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updatePromotion('999', { active: false }, '99'),
    ).rejects.toThrow(NotFoundException);
  });

  it('lists and updates limit rules with min/max bounds validation and audit', async () => {
    await expect(service.listLimitRules()).resolves.toHaveLength(1);

    const updated = await service.updateLimitRule(
      VerificationLevel.BASIC,
      { dailyLimit: '7500.00', perPaymentMin: '10.00', reason: 'Pilot' },
      '99',
    );
    expect(updated.dailyLimit).toBe('7500.00');
    expect(updated.perPaymentMin).toBe('10.00');
    expect(updated.perPaymentMax).toBe('10000.00');
    expect(auditRepo.records[0]).toMatchObject({
      actorUserId: '99',
      action: 'LIMIT_RULE_UPDATED',
      entityType: 'limit_rule',
      entityId: 'BASIC',
      reason: 'Pilot',
    });

    await expect(
      service.updateLimitRule(
        VerificationLevel.BASIC,
        { perPaymentMin: '0.00' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateLimitRule(
        VerificationLevel.BASIC,
        { perPaymentMin: '500.00', perPaymentMax: '100.00' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns NotFound for missing fee rules, limit rules and promotions', async () => {
    repo.feeRules.delete(ServiceType.WATER);
    await expect(
      service.updateFeeRule(ServiceType.WATER, { fixedAmount: '1.00' }, '99'),
    ).rejects.toThrow(NotFoundException);

    repo.limitRules.delete(VerificationLevel.VERIFIED);
    await expect(
      service.updateLimitRule(
        VerificationLevel.VERIFIED,
        { dailyLimit: '10.00' },
        '99',
      ),
    ).rejects.toThrow(NotFoundException);

    await expect(
      service.deactivatePromotion('999', {}, '99'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects invalid limit level, empty updates and unsupported fee strategies', async () => {
    await expect(
      service.updateLimitRule('GOLD' as never, { dailyLimit: '10.00' }, '99'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updateLimitRule(VerificationLevel.BASIC, {}, '99'),
    ).rejects.toThrow(BadRequestException);

    repo.feeRules.set(ServiceType.WATER, {
      ruleId: '9',
      serviceType: ServiceType.WATER,
      strategy: 'MYSTERY' as never,
      fixedAmount: null,
      percentage: null,
      minimumAmount: null,
      active: true,
      tiers: [],
    });
    await expect(
      service.updateFeeRule(ServiceType.WATER, { active: false }, '99'),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces the fields each fee strategy accepts', async () => {
    const fixed = await service.updateFeeRule(
      ServiceType.ELECTRICITY,
      { active: false },
      '99',
    );
    expect(fixed.active).toBe(false);
    await expect(
      service.updateFeeRule(
        ServiceType.ELECTRICITY,
        { tiers: [{ upToAmount: '10', feeAmount: '1' }] },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.MOBILE_TOPUP,
        { fixedAmount: '1.00' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updateFeeRule(ServiceType.MOBILE_TOPUP, {}, '99'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateFeeRule(
        ServiceType.INTERNET,
        { fixedAmount: '1.00' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updateFeeRule(ServiceType.INTERNET, {}, '99'),
    ).rejects.toThrow(BadRequestException);
  });

  it('validates money, percentage, date, id and tier inputs', async () => {
    const invalidFixedAmounts: unknown[] = [
      3,
      'abc',
      'Infinity',
      '1.234',
      '10000000000',
    ];
    for (const fixedAmount of invalidFixedAmounts) {
      await expect(
        service.updateFeeRule(
          ServiceType.ELECTRICITY,
          { fixedAmount: fixedAmount as string },
          '99',
        ),
      ).rejects.toThrow(BadRequestException);
    }

    const invalidPercentages: unknown[] = [2, 'abc', 'Infinity', '0.12345'];
    for (const percentage of invalidPercentages) {
      await expect(
        service.updateFeeRule(
          ServiceType.MOBILE_TOPUP,
          { percentage: percentage as string },
          '99',
        ),
      ).rejects.toThrow(BadRequestException);
    }

    await expect(
      service.updateFeeRule(ServiceType.INTERNET, { tiers: [] }, '99'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createPromotion(
        {
          serviceType: ServiceType.WATER,
          feeAmount: '0.00',
          startDate: 'not-a-date',
          endDate: '2026-01-01T00:00:00Z',
        },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('lists, updates every mutable promotion field and rejects empty or inverted windows', async () => {
    const created = await service.createPromotion(
      {
        serviceType: ServiceType.WATER,
        feeAmount: '0.00',
        startDate: '2026-06-01T00:00:00Z',
        endDate: '2026-06-30T23:59:59Z',
      },
      '99',
    );
    await expect(service.listPromotions()).resolves.toHaveLength(1);

    await expect(
      service.updatePromotion('0', { active: false }, '99'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updatePromotion(created.promotionId, {}, '99'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updatePromotion(
        created.promotionId,
        { startDate: '2026-07-01T00:00:00Z' },
        '99',
      ),
    ).rejects.toThrow(BadRequestException);

    const moved = await service.updatePromotion(
      created.promotionId,
      {
        serviceType: ServiceType.ELECTRICITY,
        startDate: '2026-06-02T00:00:00Z',
        active: false,
      },
      '99',
    );
    expect(moved).toMatchObject({
      serviceType: ServiceType.ELECTRICITY,
      active: false,
    });

    const extended = await service.updatePromotion(
      created.promotionId,
      { feeAmount: '0.25', endDate: '2026-07-31T23:59:59Z' },
      '99',
    );
    expect(extended.feeAmount).toBe('0.25');
    expect(extended.endDate).toEqual(new Date('2026-07-31T23:59:59Z'));
  });
});
