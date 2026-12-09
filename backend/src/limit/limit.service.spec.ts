import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  LimitRuleRecord,
  LimitRulesRepository,
} from './domain/limit-rules.repository';
import { VerificationLevel } from './domain/verification-level.enum';
import { LimitService } from './limit.service';

class InMemoryLimitRulesRepository implements LimitRulesRepository {
  private readonly store = new Map<VerificationLevel, LimitRuleRecord>([
    [
      VerificationLevel.BASIC,
      {
        verificationLevel: VerificationLevel.BASIC,
        dailyLimit: '5000',
        perPaymentMin: '5',
        perPaymentMax: '10000',
        updatedAt: new Date('2026-12-08T00:00:00Z'),
      },
    ],
    [
      VerificationLevel.VERIFIED,
      {
        verificationLevel: VerificationLevel.VERIFIED,
        dailyLimit: '30000.00',
        perPaymentMin: '5.00',
        perPaymentMax: '10000.00',
        updatedAt: new Date('2026-12-08T00:00:00Z'),
      },
    ],
  ]);

  async findByLevel(
    verificationLevel: VerificationLevel,
  ): Promise<LimitRuleRecord | null> {
    return this.store.get(verificationLevel) ?? null;
  }

  async findAll(): Promise<LimitRuleRecord[]> {
    return Array.from(this.store.values());
  }

  delete(level: VerificationLevel) {
    this.store.delete(level);
  }
}

describe('LimitService', () => {
  let repo: InMemoryLimitRulesRepository;
  let service: LimitService;

  beforeEach(() => {
    repo = new InMemoryLimitRulesRepository();
    service = new LimitService(repo);
  });

  it('returns BASIC and VERIFIED limits formatted to 2 decimal places', async () => {
    await expect(
      service.getLimits(VerificationLevel.BASIC),
    ).resolves.toEqual({
      verificationLevel: VerificationLevel.BASIC,
      dailyLimit: '5000.00',
      perPaymentMin: '5.00',
      perPaymentMax: '10000.00',
    });

    await expect(
      service.getLimits(VerificationLevel.VERIFIED),
    ).resolves.toEqual({
      verificationLevel: VerificationLevel.VERIFIED,
      dailyLimit: '30000.00',
      perPaymentMin: '5.00',
      perPaymentMax: '10000.00',
    });
  });

  it('lists all limit rules formatted to 2 decimal places', async () => {
    const list = await service.listLimits();
    expect(list).toHaveLength(2);
    expect(list[0]?.dailyLimit).toBe('5000.00');
    expect(list[1]?.dailyLimit).toBe('30000.00');
  });

  it('throws BadRequestException for an unknown verification level', async () => {
    await expect(service.getLimits('GOLD')).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.getLimits('')).rejects.toThrow(BadRequestException);
    await expect(
      service.getLimits(123 as unknown as string),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when the rule is missing in storage', async () => {
    repo.delete(VerificationLevel.BASIC);
    await expect(service.getLimits(VerificationLevel.BASIC)).rejects.toThrow(
      NotFoundException,
    );
  });
});
