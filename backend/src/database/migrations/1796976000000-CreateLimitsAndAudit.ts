import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLimitsAndAudit1796976000000 implements MigrationInterface {
  name = 'CreateLimitsAndAudit1796976000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "limit_rules" (
        "verification_level" VARCHAR(20) PRIMARY KEY,
        "daily_limit" NUMERIC(12, 2) NOT NULL,
        "per_payment_min" NUMERIC(12, 2) NOT NULL,
        "per_payment_max" NUMERIC(12, 2) NOT NULL,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_limit_rules_level"
          CHECK ("verification_level" IN ('BASIC', 'VERIFIED')),
        CONSTRAINT "chk_limit_rules_daily_positive"
          CHECK ("daily_limit" > 0),
        CONSTRAINT "chk_limit_rules_min_positive"
          CHECK ("per_payment_min" > 0),
        CONSTRAINT "chk_limit_rules_max_gte_min"
          CHECK ("per_payment_max" >= "per_payment_min")
      )
    `);

    await queryRunner.query(`
      INSERT INTO "limit_rules"
        ("verification_level", "daily_limit", "per_payment_min", "per_payment_max")
      VALUES
        ('BASIC', 5000.00, 5.00, 10000.00),
        ('VERIFIED', 30000.00, 5.00, 10000.00)
    `);

    await queryRunner.query(`
      CREATE TABLE "audit_logs" (
        "id" BIGSERIAL PRIMARY KEY,
        "actor_user_id" BIGINT NULL,
        "action" VARCHAR(64) NOT NULL,
        "entity_type" VARCHAR(64) NOT NULL,
        "entity_id" VARCHAR(64) NOT NULL,
        "reason" VARCHAR(255) NULL,
        "before" JSONB NULL,
        "after" JSONB NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "fk_audit_logs_actor_user_id"
          FOREIGN KEY ("actor_user_id") REFERENCES "users" ("user_id")
          ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_audit_logs_entity"
        ON "audit_logs" ("entity_type", "entity_id")
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_audit_logs_actor_created"
        ON "audit_logs" ("actor_user_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_audit_logs_created"
        ON "audit_logs" ("created_at")
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION
          'audit_logs is append-only: % is not allowed', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER "trg_audit_logs_immutable"
      BEFORE UPDATE OR DELETE ON "audit_logs"
      FOR EACH ROW
      EXECUTE FUNCTION prevent_audit_log_mutation()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TRIGGER IF EXISTS "trg_audit_logs_immutable" ON "audit_logs"',
    );
    await queryRunner.query(
      'DROP FUNCTION IF EXISTS prevent_audit_log_mutation()',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "audit_logs"');
    await queryRunner.query('DROP TABLE IF EXISTS "limit_rules"');
  }
}
