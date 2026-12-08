import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HardenTopUps1796774400000 implements MigrationInterface {
  name = 'HardenTopUps1796774400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "top_ups"
        ADD COLUMN "user_id" BIGINT,
        ADD COLUMN "idempotency_key" VARCHAR(128)
    `);

    await queryRunner.query(`
      UPDATE "top_ups" t
      SET "user_id" = w."user_id"
      FROM "wallets" w
      WHERE w."wallet_id" = t."wallet_id"
    `);

    await queryRunner.query(`
      ALTER TABLE "top_ups"
        ALTER COLUMN "user_id" SET NOT NULL,
        ADD CONSTRAINT "fk_top_ups_user_id"
          FOREIGN KEY ("user_id") REFERENCES "users" ("user_id")
          ON DELETE RESTRICT
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_top_ups_user_idempotency_key"
        ON "top_ups" ("user_id", "idempotency_key")
        WHERE "idempotency_key" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_ledger_entries_topup_credit"
        ON "ledger_entries" ("topup_id")
        WHERE "topup_id" IS NOT NULL AND "entry_type" = 'TOPUP'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "uq_ledger_entries_topup_credit"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "uq_top_ups_user_idempotency_key"
    `);
    await queryRunner.query(`
      ALTER TABLE "top_ups"
        DROP CONSTRAINT IF EXISTS "fk_top_ups_user_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "top_ups"
        DROP COLUMN IF EXISTS "idempotency_key",
        DROP COLUMN IF EXISTS "user_id"
    `);
  }
}
