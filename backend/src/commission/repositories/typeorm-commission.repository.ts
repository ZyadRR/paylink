import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { LedgerEntryType } from '../../wallet/domain/ledger-entry-type.enum';
import { LedgerEntry } from '../../wallet/entities/ledger-entry.entity';
import type {
  CommissionRecord,
  CommissionRepository,
  LedgerCreditRef,
  NewCommission,
} from '../domain/commission.model';
import { Commission } from '../entities/commission.entity';

@Injectable()
export class TypeOrmCommissionRepository implements CommissionRepository {
  constructor(
    @InjectRepository(Commission)
    private readonly commissions: Repository<Commission>,
    private readonly dataSource: DataSource,
  ) {}

  async findByPayment(paymentId: string): Promise<CommissionRecord | null> {
    const record = await this.commissions.findOne({ where: { paymentId } });
    return record ? this.toRecord(record) : null;
  }

  async createPending(input: NewCommission): Promise<CommissionRecord> {
    const record = await this.commissions.save(
      this.commissions.create({ ...input }),
    );
    return this.toRecord(record);
  }

  async save(record: CommissionRecord): Promise<CommissionRecord> {
    const saved = await this.commissions.save(record);
    return this.toRecord(saved);
  }

  async findLedgerCredit(commissionId: string): Promise<LedgerCreditRef | null> {
    const entry = await this.dataSource.getRepository(LedgerEntry).findOne({
      where: {
        commissionId,
        entryType: LedgerEntryType.COMMISSION,
      },
    });
    return entry ? { entryId: entry.entryId } : null;
  }

  private toRecord(record: Commission): CommissionRecord {
    return {
      commissionId: record.commissionId,
      paymentId: record.paymentId,
      agentWalletId: record.agentWalletId,
      feeAmount: record.feeAmount,
      amount: record.amount,
      status: record.status,
    };
  }
}
