import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreatePayments1797158400000 implements MigrationInterface {
  name = 'CreatePayments1797158400000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE payments (
      payment_id BIGSERIAL PRIMARY KEY,
      payment_reference VARCHAR(64) NOT NULL UNIQUE,
      customer_id BIGINT NOT NULL REFERENCES users(user_id),
      agent_id BIGINT NULL REFERENCES users(user_id),
      wallet_id BIGINT NOT NULL REFERENCES wallets(wallet_id),
      hold_id BIGINT NULL REFERENCES holds(hold_id),
      idempotency_key VARCHAR(128) NOT NULL,
      biller_code VARCHAR(40) NOT NULL,
      service_code VARCHAR(40) NOT NULL,
      account_reference VARCHAR(120) NOT NULL,
      biller_reference VARCHAR(120) NULL,
      biller_transaction_id VARCHAR(120) NULL,
      amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
      fee_amount NUMERIC(12,2) NOT NULL CHECK (fee_amount >= 0),
      total_amount NUMERIC(12,2) NOT NULL CHECK (total_amount > 0),
      status VARCHAR(16) NOT NULL CHECK (status IN ('INITIATED','FUNDS_HELD','SENT_TO_BILLER','COMPLETED','FAILED','UNKNOWN','REJECTED','REFUNDED')),
      failure_code VARCHAR(80) NULL,
      failure_message VARCHAR(255) NULL,
      last_biller_check_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_payments_customer_idempotency UNIQUE(customer_id, idempotency_key)
    )`);
    await queryRunner.query(
      'CREATE INDEX idx_payments_customer_created ON payments(customer_id, created_at DESC)',
    );
    await queryRunner.query(
      'CREATE INDEX idx_payments_status_created ON payments(status, created_at)',
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE payments');
  }
}
