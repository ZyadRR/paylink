import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
@Entity({ name: 'biller_required_fields' })
export class RequiredField {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'field_id' }) fieldId!: string;
  @Column({ name: 'service_id', type: 'bigint' }) serviceId!: string;
  @Column({ type: 'varchar', length: 60 }) name!: string;
  @Column({ type: 'varchar', length: 120 }) label!: string;
  @Column({ name: 'field_type', type: 'varchar', length: 20, default: 'text' }) fieldType!: string;
  @Column({ type: 'boolean', default: true }) required!: boolean;
}
