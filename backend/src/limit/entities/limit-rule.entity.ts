import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { VerificationLevel } from '../domain/verification-level.enum';

@Entity({ name: 'limit_rules' })
export class LimitRule {
  @PrimaryColumn({ name: 'verification_level', type: 'varchar', length: 20 })
  verificationLevel!: VerificationLevel;

  @Column({ name: 'daily_limit', type: 'numeric', precision: 12, scale: 2 })
  dailyLimit!: string;

  @Column({
    name: 'per_payment_min',
    type: 'numeric',
    precision: 12,
    scale: 2,
  })
  perPaymentMin!: string;

  @Column({
    name: 'per_payment_max',
    type: 'numeric',
    precision: 12,
    scale: 2,
  })
  perPaymentMax!: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
