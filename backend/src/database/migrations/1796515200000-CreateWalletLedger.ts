import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWalletLedger1796515200000 implements MigrationInterface {
  name = 'CreateWalletLedger1796515200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "users" (
        "user_id" BIGSERIAL PRIMARY KEY,
        "full_name" VARCHAR(150) NOT NULL,
        "email" VARCHAR(255) NOT NULL,
        "phone" VARCHAR(20) NOT NULL,
        "password_hash" VARCHAR(255) NOT NULL,
        "role" VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER',
        "verification_level" VARCHAR(20) NOT NULL DEFAULT 'BASIC',
        "account_status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        "blocked_until" TIMESTAMPTZ,
        "block_reason" VARCHAR(255),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "uq_users_email" UNIQUE ("email"),
        CONSTRAINT "chk_users_verification_level"
          CHECK ("verification_level" IN ('BASIC', 'VERIFIED')),
        CONSTRAINT "chk_users_account_status"
          CHECK ("account_status" IN ('ACTIVE', 'BLOCKED'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "wallets" (
        "wallet_id" BIGSERIAL PRIMARY KEY,
        "user_id" BIGINT NOT NULL,
        "currency" VARCHAR(3) NOT NULL DEFAULT 'EGP',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "uq_wallets_user_id" UNIQUE ("user_id"),
        CONSTRAINT "chk_wallets_currency"
          CHECK (char_length("currency") = 3),
        CONSTRAINT "fk_wallets_user_id"
          FOREIGN KEY ("user_id") REFERENCES "users" ("user_id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "ledger_entries" (
        "entry_id" BIGSERIAL PRIMARY KEY,
        "wallet_id" BIGINT NOT NULL,
        "payment_id" BIGINT,
        "topup_id" BIGINT,
        "refund_request_id" BIGINT,
        "commission_id" BIGINT,
        "hold_id" BIGINT,
        "entry_type" VARCHAR(32) NOT NULL,
        "balance_bucket" VARCHAR(16) NOT NULL,
        "amount" NUMERIC(12, 2) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_ledger_entries_amount_not_zero"
          CHECK ("amount" <> 0),
        CONSTRAINT "chk_ledger_entries_entry_type"
          CHECK ("entry_type" IN (
            'TOPUP', 'HOLD', 'RELEASE', 'CHARGE',
            'FEE_INCOME', 'COMMISSION', 'REFUND'
          )),
        CONSTRAINT "chk_ledger_entries_balance_bucket"
          CHECK ("balance_bucket" IN ('AVAILABLE', 'HELD')),
        CONSTRAINT "fk_ledger_entries_wallet_id"
          FOREIGN KEY ("wallet_id") REFERENCES "wallets" ("wallet_id")
          ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_ledger_entries_wallet_created"
        ON "ledger_entries" ("wallet_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_ledger_entries_wallet_bucket"
        ON "ledger_entries" ("wallet_id", "balance_bucket")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "ledger_entries"');
    await queryRunner.query('DROP TABLE "wallets"');
    await queryRunner.query('DROP TABLE "users"');
  }
}
