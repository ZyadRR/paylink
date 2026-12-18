import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity({ name: 'biller_services' })
@Index('uq_biller_services_code', ['billerId', 'code'], { unique: true })
export class BillerServiceEntity {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'service_id' }) serviceId!: string;
  @Column({ name: 'biller_id', type: 'bigint' }) billerId!: string;
  @Column({ type: 'varchar', length: 40 }) code!: string;
  @Column({ type: 'varchar', length: 120 }) name!: string;
  @Column({ name: 'is_active', type: 'boolean', default: true }) isActive!: boolean;
}
