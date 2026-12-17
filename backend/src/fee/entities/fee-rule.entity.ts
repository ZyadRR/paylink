import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { FeeStrategyKind } from '../domain/fee-rules.repository';
import type { ServiceType } from '../domain/service-type.enum';

@Entity({ name: 'fee_rules' })
export class FeeRule {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'rule_id' })
  ruleId!: string;

  @Column({ name: 'service_type', type: 'varchar', length: 24 })
  serviceType!: ServiceType;

  @Column({ type: 'varchar', length: 24 })
  strategy!: FeeStrategyKind;

  @Column({
    name: 'fixed_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  fixedAmount!: string | null;

  @Column({ type: 'numeric', precision: 8, scale: 4, nullable: true })
  percentage!: string | null;

  @Column({
    name: 'minimum_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  minimumAmount!: string | null;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}
