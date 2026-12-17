import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { RefundRequestStatus } from '../domain/refund-request-status.enum';

@Entity({ name: 'refund_requests' })
export class RefundRequest {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'refund_request_id' })
  refundRequestId!: string;

  @Column({ name: 'payment_id', type: 'bigint' })
  paymentId!: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ type: 'varchar', length: 255 })
  reason!: string;

  @Column({ type: 'varchar', length: 16, default: 'PENDING' })
  status!: RefundRequestStatus;

  @Column({ name: 'decided_by', type: 'bigint', nullable: true })
  decidedBy!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
