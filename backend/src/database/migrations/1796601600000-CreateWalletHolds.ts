import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWalletHolds1796601600000 implements MigrationInterface {
  name = 'CreateWalletHolds1796601600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "holds" (
        "hold_id" BIGSERIAL PRIMARY KEY,
        "wallet_id" BIGINT NOT NULL,
        "payment_id" BIGINT,
        "amount" NUMERIC(12, 2) NOT NULL,
        "status" VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_holds_amount_positive"
          CHECK ("amount" > 0),
        CONSTRAINT "chk_holds_status"
          CHECK ("status" IN ('ACTIVE', 'RELEASED', 'CHARGED')),
        CONSTRAINT "fk_holds_wallet_id"
          FOREIGN KEY ("wallet_id") REFERENCES "wallets" ("wallet_id")
          ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_holds_wallet_status"
        ON "holds" ("wallet_id", "status")
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_ledger_entry_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION
          'ledger_entries is append-only: % is not allowed', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_ledger_entries_immutable"
      BEFORE UPDATE OR DELETE ON "ledger_entries"
      FOR EACH ROW
      EXECUTE FUNCTION prevent_ledger_entry_mutation()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TRIGGER IF EXISTS "trg_ledger_entries_immutable" ON "ledger_entries"',
    );
    await queryRunner.query(
      'DROP FUNCTION IF EXISTS prevent_ledger_entry_mutation()',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "holds"');
  }
}
