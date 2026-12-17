import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TopUpMethod } from '../domain/top-up-method.enum';
import { TopUpStatus } from '../domain/top-up-status.enum';

@Entity({ name: 'top_ups' })
@Index('idx_top_ups_wallet_created', ['walletId', 'createdAt'])
export class TopUp {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'topup_id' })
  topUpId!: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'wallet_id', type: 'bigint' })
  walletId!: string;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  idempotencyKey!: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 24 })
  method!: TopUpMethod;

  @Column({ type: 'varchar', length: 16, default: TopUpStatus.PENDING })
  status!: TopUpStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
