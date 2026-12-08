import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTopUps1796688000000 implements MigrationInterface {
  name = 'CreateTopUps1796688000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "top_ups" (
        "topup_id" BIGSERIAL PRIMARY KEY,
        "wallet_id" BIGINT NOT NULL,
        "amount" NUMERIC(12, 2) NOT NULL,
        "method" VARCHAR(24) NOT NULL,
        "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_top_ups_amount_positive"
          CHECK ("amount" > 0),
        CONSTRAINT "chk_top_ups_method"
          CHECK ("method" IN ('SIMULATED_CARD')),
        CONSTRAINT "chk_top_ups_status"
          CHECK ("status" IN ('PENDING', 'SUCCEEDED', 'FAILED')),
        CONSTRAINT "fk_top_ups_wallet_id"
          FOREIGN KEY ("wallet_id") REFERENCES "wallets" ("wallet_id")
          ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_top_ups_wallet_created"
        ON "top_ups" ("wallet_id", "created_at")
    `);

    await queryRunner.query(`
      ALTER TABLE "ledger_entries"
        ADD CONSTRAINT "fk_ledger_entries_topup_id"
        FOREIGN KEY ("topup_id") REFERENCES "top_ups" ("topup_id")
        ON DELETE RESTRICT
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ledger_entries"
        DROP CONSTRAINT IF EXISTS "fk_ledger_entries_topup_id"
    `);
    await queryRunner.query('DROP TABLE IF EXISTS "top_ups"');
  }
}
