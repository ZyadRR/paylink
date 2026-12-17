import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PaymentStatus } from '../payment-status.enum';

@Entity({ name: 'payments' })
@Index('uq_payments_customer_idempotency', ['customerId', 'idempotencyKey'], {
  unique: true,
})
@Index('idx_payments_customer_created', ['customerId', 'createdAt'])
@Index('idx_payments_status_created', ['status', 'createdAt'])
export class Payment {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'payment_id' })
  paymentId!: string;
  @Column({
    name: 'payment_reference',
    type: 'varchar',
    length: 64,
    unique: true,
  })
  paymentReference!: string;
  @Column({ name: 'customer_id', type: 'bigint' }) customerId!: string;
  @Column({ name: 'agent_id', type: 'bigint', nullable: true }) agentId!:
    | string
    | null;
  @Column({ name: 'wallet_id', type: 'bigint' }) walletId!: string;
  @Column({ name: 'hold_id', type: 'bigint', nullable: true }) holdId!:
    | string
    | null;
  @Column({ name: 'idempotency_key', type: 'varchar', length: 128 })
  idempotencyKey!: string;
  @Column({ name: 'biller_code', type: 'varchar', length: 40 })
  billerCode!: string;
  @Column({ name: 'service_code', type: 'varchar', length: 40 })
  serviceCode!: string;
  @Column({ name: 'account_reference', type: 'varchar', length: 120 })
  accountReference!: string;
  @Column({
    name: 'biller_reference',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  billerReference!: string | null;
  @Column({
    name: 'biller_transaction_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  billerTransactionId!: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 2 }) amount!: string;
  @Column({ name: 'fee_amount', type: 'numeric', precision: 12, scale: 2 })
  feeAmount!: string;
  @Column({ name: 'total_amount', type: 'numeric', precision: 12, scale: 2 })
  totalAmount!: string;
  @Column({ type: 'varchar', length: 16, default: PaymentStatus.INITIATED })
  status!: PaymentStatus;
  @Column({ name: 'failure_code', type: 'varchar', length: 80, nullable: true })
  failureCode!: string | null;
  @Column({
    name: 'failure_message',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  failureMessage!: string | null;
  @Column({ name: 'last_biller_check_at', type: 'timestamptz', nullable: true })
  lastBillerCheckAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
