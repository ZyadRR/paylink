import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Reconciliation's own read model, filled from payment events (never from the payments table). */
@Entity({ name: 'reconciliation_payment_snapshots' })
@Index('idx_recon_snapshots_biller_event', ['billerCode', 'lastEventAt'])
export class ReconciliationPaymentSnapshot {
  @PrimaryColumn({ name: 'payment_reference', type: 'varchar', length: 64 })
  paymentReference!: string;

  @Column({ name: 'biller_code', type: 'varchar', length: 40 })
  billerCode!: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @Column({
    name: 'biller_transaction_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  billerTransactionId!: string | null;

  @Column({ name: 'last_event_type', type: 'varchar', length: 32 })
  lastEventType!: string;

  @Column({ name: 'last_event_at', type: 'timestamptz' })
  lastEventAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity({ name: 'reconciliation_runs' })
export class ReconciliationRun {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'run_id' })
  id!: string;

  @Column({ name: 'biller_code', type: 'varchar', length: 40 })
  billerCode!: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255, nullable: true })
  fileName!: string | null;

  @Column({ name: 'uploaded_by', type: 'bigint' })
  uploadedBy!: string;

  @Column({ name: 'total_rows', type: 'int' })
  totalRows!: number;

  @Column({ name: 'matched_rows', type: 'int' })
  matchedRows!: number;

  @Column({ name: 'difference_count', type: 'int' })
  differenceCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'reconciliation_differences' })
@Index('idx_recon_differences_run', ['runId'])
export class ReconciliationDifference {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'difference_id' })
  id!: string;

  @Column({ name: 'run_id', type: 'bigint' })
  runId!: string;

  @Column({ type: 'varchar', length: 40 })
  type!: string;

  @Column({ name: 'payment_reference', type: 'varchar', length: 64 })
  paymentReference!: string;

  @Column({ name: 'our_status', type: 'varchar', length: 16, nullable: true })
  ourStatus!: string | null;

  @Column({
    name: 'biller_status',
    type: 'varchar',
    length: 16,
    nullable: true,
  })
  billerStatus!: string | null;

  @Column({
    name: 'our_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  ourAmount!: string | null;

  @Column({
    name: 'biller_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  billerAmount!: string | null;

  @Column({ name: 'flagged_for_support', type: 'boolean', default: true })
  flaggedForSupport!: boolean;
}
