import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { HoldStatus } from '../domain/hold-status.enum';

@Entity({ name: 'holds' })
@Index('idx_holds_wallet_status', ['walletId', 'status'])
export class Hold {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'hold_id' })
  holdId!: string;

  @Column({ name: 'wallet_id', type: 'bigint' })
  walletId!: string;

  @Column({ name: 'payment_id', type: 'bigint', nullable: true })
  paymentId!: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 16, default: HoldStatus.ACTIVE })
  status!: HoldStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
