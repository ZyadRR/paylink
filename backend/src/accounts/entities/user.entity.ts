import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'users' })
export class User {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'user_id' })
  userId!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName!: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({ type: 'varchar', length: 20 })
  phone!: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 20, default: 'CUSTOMER' })
  role!: string;

  @Column({
    name: 'verification_level',
    type: 'varchar',
    length: 20,
    default: 'BASIC',
  })
  verificationLevel!: string;

  @Column({
    name: 'account_status',
    type: 'varchar',
    length: 20,
    default: 'ACTIVE',
  })
  accountStatus!: string;

  @Column({ name: 'blocked_until', type: 'timestamptz', nullable: true })
  blockedUntil!: Date | null;

  @Column({
    name: 'block_reason',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  blockReason!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
