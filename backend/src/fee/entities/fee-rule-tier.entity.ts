import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'fee_rule_tiers' })
export class FeeRuleTier {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'tier_id' })
  tierId!: string;

  @Column({ name: 'rule_id', type: 'bigint' })
  ruleId!: string;

  @Column({
    name: 'up_to_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  upToAmount!: string | null;

  @Column({ name: 'fee_amount', type: 'numeric', precision: 12, scale: 2 })
  feeAmount!: string;
}
