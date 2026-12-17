import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type {
  LimitRuleRecord,
  LimitRulesRepository,
} from '../domain/limit-rules.repository';
import type { VerificationLevel } from '../domain/verification-level.enum';
import { LimitRule } from '../entities/limit-rule.entity';

@Injectable()
export class TypeOrmLimitRulesRepository implements LimitRulesRepository {
  constructor(
    @InjectRepository(LimitRule)
    private readonly rules: Repository<LimitRule>,
  ) {}

  async findByLevel(
    verificationLevel: VerificationLevel,
  ): Promise<LimitRuleRecord | null> {
    const row = await this.rules.findOne({ where: { verificationLevel } });
    return row ? this.toRecord(row) : null;
  }

  async findAll(): Promise<LimitRuleRecord[]> {
    const rows = await this.rules.find({
      order: { verificationLevel: 'ASC' },
    });
    return rows.map((row) => this.toRecord(row));
  }

  private toRecord(row: LimitRule): LimitRuleRecord {
    return {
      verificationLevel: row.verificationLevel,
      dailyLimit: row.dailyLimit,
      perPaymentMin: row.perPaymentMin,
      perPaymentMax: row.perPaymentMax,
      updatedAt: row.updatedAt,
    };
  }
}
