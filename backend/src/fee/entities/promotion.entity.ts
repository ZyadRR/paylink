import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { ServiceType } from '../domain/service-type.enum';

@Entity({ name: 'promotions' })
export class Promotion {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'promotion_id' })
  promotionId!: string;

  @Column({ name: 'service_type', type: 'varchar', length: 24 })
  serviceType!: ServiceType;

  @Column({ name: 'fee_amount', type: 'numeric', precision: 12, scale: 2 })
  feeAmount!: string;

  @Column({ name: 'start_date', type: 'timestamptz' })
  startDate!: Date;

  @Column({ name: 'end_date', type: 'timestamptz' })
  endDate!: Date;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}
