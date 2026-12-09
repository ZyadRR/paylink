import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CommissionStatus } from '../domain/commission-status.enum';

@Entity({ name: 'commissions' })
export class Commission {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'commission_id' })
  commissionId!: string;

  @Column({ name: 'payment_id', type: 'bigint' })
  paymentId!: string;

  @Column({ name: 'agent_wallet_id', type: 'bigint' })
  agentWalletId!: string;

  @Column({ name: 'fee_amount', type: 'numeric', precision: 12, scale: 2 })
  feeAmount!: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 16, default: CommissionStatus.PENDING })
  status!: CommissionStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
