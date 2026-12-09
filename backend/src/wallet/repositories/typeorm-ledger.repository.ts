import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { BalanceBucket } from '../domain/balance-bucket.enum';
import type {
  LedgerBalances,
  LedgerRepository,
  NewLedgerEntry,
} from '../domain/ledger.repository';
import { LedgerEntry } from '../entities/ledger-entry.entity';

@Injectable()
export class TypeOrmLedgerRepository implements LedgerRepository {
  constructor(
    @InjectRepository(LedgerEntry)
    private readonly repository: Repository<LedgerEntry>,
    private readonly dataSource: DataSource,
  ) {}

  async append(entries: NewLedgerEntry[]): Promise<LedgerEntry[]> {
    if (entries.length === 0) {
      return [];
    }

    const rows = entries.map((entry) =>
      this.repository.create({
        walletId: entry.walletId,
        entryType: entry.entryType,
        balanceBucket: entry.balanceBucket,
        amount: entry.amount,
        paymentId: entry.paymentId ?? null,
        topupId: entry.topupId ?? null,
        refundRequestId: entry.refundRequestId ?? null,
        commissionId: entry.commissionId ?? null,
        holdId: entry.holdId ?? null,
      }),
    );

    return this.dataSource.transaction((manager) =>
      manager.save(LedgerEntry, rows),
    );
  }

  async balances(walletId: string): Promise<LedgerBalances> {
    const rows = await this.repository
      .createQueryBuilder('entry')
      .select('entry.balanceBucket', 'bucket')
      .addSelect('COALESCE(SUM(entry.amount), 0)', 'total')
      .where('entry.walletId = :walletId', { walletId })
      .groupBy('entry.balanceBucket')
      .getRawMany<{ bucket: BalanceBucket; total: string }>();

    let available = '0';
    let held = '0';

    for (const row of rows) {
      if (row.bucket === BalanceBucket.AVAILABLE) {
        available = row.total;
      }

      if (row.bucket === BalanceBucket.HELD) {
        held = row.total;
      }
    }

    return { available, held };
  }

  async sum(walletId: string, bucket: BalanceBucket): Promise<string> {
    const row = await this.repository
      .createQueryBuilder('entry')
      .select('COALESCE(SUM(entry.amount), 0)', 'total')
      .where('entry.walletId = :walletId', { walletId })
      .andWhere('entry.balanceBucket = :bucket', { bucket })
      .getRawOne<{ total: string }>();

    return row?.total ?? '0';
  }

  list(walletId: string): Promise<LedgerEntry[]> {
    return this.repository.find({
      where: { walletId },
      order: { createdAt: 'ASC', entryId: 'ASC' },
    });
  }
}
