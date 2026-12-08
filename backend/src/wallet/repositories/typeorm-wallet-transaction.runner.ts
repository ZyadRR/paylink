import { Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import type {
  AuditLogRecord,
  RecordAuditInput,
} from '../../audit/domain/audit.repository';
import { BalanceBucket } from '../domain/balance-bucket.enum';
import { HoldStatus } from '../domain/hold-status.enum';
import type {
  LedgerBalances,
  NewLedgerEntry,
} from '../domain/ledger.repository';
import type {
  NewHold,
  WalletTransaction,
  WalletTransactionRunner,
} from '../domain/wallet-transaction';
import { Hold } from '../entities/hold.entity';
import { LedgerEntry } from '../entities/ledger-entry.entity';
import { Wallet } from '../entities/wallet.entity';

@Injectable()
export class TypeOrmWalletTransactionRunner
  implements WalletTransactionRunner
{
  constructor(
    private readonly dataSource: DataSource,
    @Optional()
    private readonly audit?: AuditService,
  ) {}

  run<T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((manager) =>
      work(new TypeOrmWalletTransaction(manager, this.audit)),
    );
  }
}

class TypeOrmWalletTransaction implements WalletTransaction {
  constructor(
    private readonly manager: EntityManager,
    private readonly audit?: AuditService,
  ) {}

  lockWallet(walletId: string): Promise<Wallet | null> {
    return this.manager
      .getRepository(Wallet)
      .createQueryBuilder('wallet')
      .setLock('pessimistic_write')
      .where('wallet.walletId = :walletId', { walletId })
      .getOne();
  }

  async balances(walletId: string): Promise<LedgerBalances> {
    const rows = await this.manager
      .getRepository(LedgerEntry)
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

  createHold(data: NewHold): Promise<Hold> {
    const repository = this.manager.getRepository(Hold);
    const hold = repository.create({
      walletId: data.walletId,
      paymentId: data.paymentId ?? null,
      amount: data.amount,
      status: data.status ?? HoldStatus.ACTIVE,
    });

    return repository.save(hold);
  }

  findHold(holdId: string): Promise<Hold | null> {
    return this.manager.getRepository(Hold).findOneBy({ holdId });
  }

  lockHold(holdId: string): Promise<Hold | null> {
    return this.manager
      .getRepository(Hold)
      .createQueryBuilder('hold')
      .setLock('pessimistic_write')
      .where('hold.holdId = :holdId', { holdId })
      .getOne();
  }

  updateHoldStatus(hold: Hold, status: HoldStatus): Promise<Hold> {
    hold.status = status;
    return this.manager.getRepository(Hold).save(hold);
  }

  async appendLedger(entries: NewLedgerEntry[]): Promise<LedgerEntry[]> {
    if (entries.length === 0) {
      return [];
    }

    const repository = this.manager.getRepository(LedgerEntry);
    const rows = entries.map((entry) =>
      repository.create({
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

    return repository.save(rows);
  }

  recordAudit(input: RecordAuditInput): Promise<AuditLogRecord> {
    if (!this.audit) {
      throw new Error('AuditService is not available in wallet transaction');
    }
    return this.audit.record(input, this.manager);
  }
}
