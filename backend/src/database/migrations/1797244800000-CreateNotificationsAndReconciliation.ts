import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNotificationsAndReconciliation1797244800000 implements MigrationInterface {
  name = 'CreateNotificationsAndReconciliation1797244800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "notification_id" BIGSERIAL PRIMARY KEY,
        "payment_reference" VARCHAR(64) NOT NULL,
        "event_type" VARCHAR(32) NOT NULL,
        "channel" VARCHAR(8) NOT NULL,
        "recipient" VARCHAR(255) NOT NULL,
        "subject" VARCHAR(255) NOT NULL,
        "body" TEXT NOT NULL,
        "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
        "attempts" INTEGER NOT NULL DEFAULT 0,
        "last_error" VARCHAR(255) NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_notifications_channel"
          CHECK ("channel" IN ('SMS', 'EMAIL', 'PUSH')),
        CONSTRAINT "chk_notifications_status"
          CHECK ("status" IN ('PENDING', 'SENT', 'UNDELIVERED')),
        CONSTRAINT "chk_notifications_attempts" CHECK ("attempts" >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_notifications_payment_event_channel"
        ON "notifications" ("payment_reference", "event_type", "channel")
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_notifications_status" ON "notifications" ("status")`,
    );

    await queryRunner.query(`
      CREATE TABLE "reconciliation_payment_snapshots" (
        "payment_reference" VARCHAR(64) PRIMARY KEY,
        "biller_code" VARCHAR(40) NOT NULL,
        "amount" NUMERIC(12, 2) NOT NULL,
        "status" VARCHAR(16) NOT NULL,
        "biller_transaction_id" VARCHAR(120) NULL,
        "last_event_type" VARCHAR(32) NOT NULL,
        "last_event_at" TIMESTAMPTZ NOT NULL,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_recon_snapshots_amount" CHECK ("amount" >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_recon_snapshots_biller_event"
        ON "reconciliation_payment_snapshots" ("biller_code", "last_event_at")
    `);

    await queryRunner.query(`
      CREATE TABLE "reconciliation_runs" (
        "run_id" BIGSERIAL PRIMARY KEY,
        "biller_code" VARCHAR(40) NOT NULL,
        "file_name" VARCHAR(255) NULL,
        "uploaded_by" BIGINT NOT NULL,
        "total_rows" INTEGER NOT NULL,
        "matched_rows" INTEGER NOT NULL,
        "difference_count" INTEGER NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "fk_recon_runs_uploaded_by"
          FOREIGN KEY ("uploaded_by") REFERENCES "users" ("user_id")
          ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "reconciliation_differences" (
        "difference_id" BIGSERIAL PRIMARY KEY,
        "run_id" BIGINT NOT NULL,
        "type" VARCHAR(40) NOT NULL,
        "payment_reference" VARCHAR(64) NOT NULL,
        "our_status" VARCHAR(16) NULL,
        "biller_status" VARCHAR(16) NULL,
        "our_amount" NUMERIC(12, 2) NULL,
        "biller_amount" NUMERIC(12, 2) NULL,
        "flagged_for_support" BOOLEAN NOT NULL DEFAULT TRUE,
        CONSTRAINT "fk_recon_differences_run"
          FOREIGN KEY ("run_id") REFERENCES "reconciliation_runs" ("run_id")
          ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_recon_differences_run" ON "reconciliation_differences" ("run_id")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS "reconciliation_differences"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "reconciliation_runs"');
    await queryRunner.query(
      'DROP TABLE IF EXISTS "reconciliation_payment_snapshots"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "notifications"');
  }
}
