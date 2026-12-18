import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn, CreateDateColumn } from 'typeorm';
@Entity({ name: 'billers' })
@Index('uq_billers_code', ['code'], { unique: true })
export class Biller {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'biller_id' }) billerId!: string;
  @Column({ type: 'varchar', length: 40 }) code!: string;
  @Column({ type: 'varchar', length: 120 }) name!: string;
  @Column({ type: 'varchar', length: 24 }) integrationType!: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) baseUrl!: string | null;
  @Column({ type: 'boolean', default: true }) isActive!: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt!: Date;
}
