import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { BalanceBucket } from '../domain/balance-bucket.enum';
import { LedgerEntryType } from '../domain/ledger-entry-type.enum';

@Entity({ name: 'ledger_entries' })
@Index('idx_ledger_entries_wallet_created', ['walletId', 'createdAt'])
@Index('idx_ledger_entries_wallet_bucket', ['walletId', 'balanceBucket'])
export class LedgerEntry {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'entry_id' })
  entryId!: string;

  @Column({ name: 'wallet_id', type: 'bigint' })
  walletId!: string;

  @Column({ name: 'payment_id', type: 'bigint', nullable: true })
  paymentId!: string | null;

  @Column({ name: 'topup_id', type: 'bigint', nullable: true })
  topupId!: string | null;

  @Column({ name: 'refund_request_id', type: 'bigint', nullable: true })
  refundRequestId!: string | null;

  @Column({ name: 'commission_id', type: 'bigint', nullable: true })
  commissionId!: string | null;

  @Column({ name: 'hold_id', type: 'bigint', nullable: true })
  holdId!: string | null;

  @Column({ name: 'entry_type', type: 'varchar', length: 32 })
  entryType!: LedgerEntryType;

  @Column({ name: 'balance_bucket', type: 'varchar', length: 16 })
  balanceBucket!: BalanceBucket;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
