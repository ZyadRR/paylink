import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFeeRulesAndCommissions1796889600000
  implements MigrationInterface
{
  name = 'CreateFeeRulesAndCommissions1796889600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "fee_rules" (
        "rule_id" BIGSERIAL PRIMARY KEY,
        "service_type" VARCHAR(24) NOT NULL,
        "strategy" VARCHAR(24) NOT NULL,
        "fixed_amount" NUMERIC(12,2),
        "percentage" NUMERIC(8,4),
        "minimum_amount" NUMERIC(12,2),
        "active" BOOLEAN NOT NULL DEFAULT TRUE,
        CONSTRAINT "uq_fee_rules_service_type" UNIQUE ("service_type"),
        CONSTRAINT "chk_fee_rules_service_type"
          CHECK ("service_type" IN ('ELECTRICITY','WATER','MOBILE_TOPUP','INTERNET')),
        CONSTRAINT "chk_fee_rules_strategy"
          CHECK ("strategy" IN ('FIXED','PERCENTAGE_MINIMUM','TIERED'))
      )
    `);

    await queryRunner.query(`
      INSERT INTO "fee_rules"
        ("service_type", "strategy", "fixed_amount", "percentage", "minimum_amount")
      VALUES
        ('ELECTRICITY', 'FIXED', 2.50, NULL, NULL),
        ('WATER', 'FIXED', 2.50, NULL, NULL),
        ('MOBILE_TOPUP', 'PERCENTAGE_MINIMUM', NULL, 0.0150, 1.00),
        ('INTERNET', 'TIERED', NULL, NULL, NULL)
    `);

    await queryRunner.query(`
      CREATE TABLE "fee_rule_tiers" (
        "tier_id" BIGSERIAL PRIMARY KEY,
        "rule_id" BIGINT NOT NULL,
        "up_to_amount" NUMERIC(12,2),
        "fee_amount" NUMERIC(12,2) NOT NULL,
        CONSTRAINT "fk_fee_rule_tiers_rule_id"
          FOREIGN KEY ("rule_id") REFERENCES "fee_rules" ("rule_id") ON DELETE CASCADE,
        CONSTRAINT "chk_fee_rule_tiers_amount" CHECK ("fee_amount" >= 0),
        CONSTRAINT "chk_fee_rule_tiers_up_to" CHECK ("up_to_amount" IS NULL OR "up_to_amount" > 0)
      )
    `);

    await queryRunner.query(`
      INSERT INTO "fee_rule_tiers" ("rule_id", "up_to_amount", "fee_amount")
      SELECT "rule_id", 200.00, 2.00 FROM "fee_rules" WHERE "service_type" = 'INTERNET'
    `);
    await queryRunner.query(`
      INSERT INTO "fee_rule_tiers" ("rule_id", "up_to_amount", "fee_amount")
      SELECT "rule_id", NULL, 4.00 FROM "fee_rules" WHERE "service_type" = 'INTERNET'
    `);

    await queryRunner.query(`
      CREATE TABLE "promotions" (
        "promotion_id" BIGSERIAL PRIMARY KEY,
        "service_type" VARCHAR(24) NOT NULL,
        "fee_amount" NUMERIC(12,2) NOT NULL DEFAULT 0,
        "start_date" TIMESTAMPTZ NOT NULL,
        "end_date" TIMESTAMPTZ NOT NULL,
        "active" BOOLEAN NOT NULL DEFAULT TRUE,
        CONSTRAINT "chk_promotions_service_type"
          CHECK ("service_type" IN ('ELECTRICITY','WATER','MOBILE_TOPUP','INTERNET')),
        CONSTRAINT "chk_promotions_fee_amount" CHECK ("fee_amount" >= 0),
        CONSTRAINT "chk_promotions_window" CHECK ("start_date" <= "end_date")
      )
    `);

    // Historical and inactive: it must never change a normal fee by accident.
    await queryRunner.query(`
      INSERT INTO "promotions"
        ("service_type", "fee_amount", "start_date", "end_date", "active")
      VALUES
        ('WATER', 0.00, '2020-01-01T00:00:00Z', '2020-01-31T23:59:59Z', FALSE)
    `);

    await queryRunner.query(`
      CREATE TABLE "commissions" (
        "commission_id" BIGSERIAL PRIMARY KEY,
        "payment_id" BIGINT NOT NULL,
        "agent_wallet_id" BIGINT NOT NULL,
        "fee_amount" NUMERIC(12,2) NOT NULL,
        "amount" NUMERIC(12,2) NOT NULL,
        "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "uq_commissions_payment_id" UNIQUE ("payment_id"),
        CONSTRAINT "fk_commissions_agent_wallet_id"
          FOREIGN KEY ("agent_wallet_id") REFERENCES "wallets" ("wallet_id") ON DELETE RESTRICT,
        CONSTRAINT "chk_commissions_fee_amount" CHECK ("fee_amount" >= 0),
        CONSTRAINT "chk_commissions_amount" CHECK ("amount" >= 0),
        CONSTRAINT "chk_commissions_status"
          CHECK ("status" IN ('PENDING','COMPLETED','FAILED'))
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_commissions_agent_status"
        ON "commissions" ("agent_wallet_id", "status")
    `);

    await queryRunner.query(`
      ALTER TABLE "ledger_entries"
        ADD CONSTRAINT "fk_ledger_entries_commission_id"
          FOREIGN KEY ("commission_id") REFERENCES "commissions" ("commission_id")
          ON DELETE RESTRICT
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_ledger_entries_commission_credit"
        ON "ledger_entries" ("commission_id")
        WHERE "commission_id" IS NOT NULL AND "entry_type" = 'COMMISSION'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "uq_ledger_entries_commission_credit"
    `);
    await queryRunner.query(`
      ALTER TABLE "ledger_entries"
        DROP CONSTRAINT IF EXISTS "fk_ledger_entries_commission_id"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "commissions"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "promotions"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "fee_rule_tiers"
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "fee_rules"
    `);
  }
}
