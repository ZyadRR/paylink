import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'wallets' })
export class Wallet {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'wallet_id' })
  walletId!: string;

  @Column({ name: 'user_id', type: 'bigint', unique: true })
  userId!: string;

  @Column({ type: 'varchar', length: 3, default: 'EGP' })
  currency!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
