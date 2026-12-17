import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRefundRequests1797062400000 implements MigrationInterface {
  name = 'CreateRefundRequests1797062400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "refund_requests" (
        "refund_request_id" BIGSERIAL PRIMARY KEY,
        "payment_id" BIGINT NOT NULL,
        "user_id" BIGINT NOT NULL,
        "reason" VARCHAR(255) NOT NULL,
        "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
        "decided_by" BIGINT NULL,
        "decided_at" TIMESTAMPTZ NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_refund_requests_status"
          CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED')),
        CONSTRAINT "fk_refund_requests_user_id"
          FOREIGN KEY ("user_id") REFERENCES "users" ("user_id")
          ON DELETE RESTRICT,
        CONSTRAINT "fk_refund_requests_decided_by"
          FOREIGN KEY ("decided_by") REFERENCES "users" ("user_id")
          ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_refund_requests_user_created"
        ON "refund_requests" ("user_id", "created_at")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_refund_requests_active_payment"
        ON "refund_requests" ("payment_id")
        WHERE "status" IN ('PENDING', 'APPROVED')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS "uq_refund_requests_active_payment"',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS "idx_refund_requests_user_created"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "refund_requests"');
  }
}
