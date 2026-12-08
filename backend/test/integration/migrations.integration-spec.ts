import { DataSource } from 'typeorm';
import { createIntegrationDataSource } from './test-data-source';

describe('database migrations (Postgres integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = createIntegrationDataSource();
    await dataSource.initialize();
    await dataSource.runMigrations();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('runs the top-ups migration up, down, then up without removing Phase 2 schema', async () => {
    const topUpsBefore = await dataSource.query(
      `SELECT to_regclass('public.top_ups') AS name`,
    );
    expect(topUpsBefore[0]?.name).toBe('top_ups');

    const holdsBefore = await dataSource.query(
      `SELECT to_regclass('public.holds') AS name`,
    );
    expect(holdsBefore[0]?.name).toBe('holds');

    const triggerBefore = await dataSource.query(
      `SELECT tgname FROM pg_trigger
       WHERE tgname = 'trg_ledger_entries_immutable'`,
    );
    expect(triggerBefore).toHaveLength(1);

    const topUpForeignKeyBefore = await dataSource.query(
      `SELECT conname FROM pg_constraint
       WHERE conname = 'fk_ledger_entries_topup_id'`,
    );
    expect(topUpForeignKeyBefore).toHaveLength(1);

    // Test ledger rows reference commissions; clear them before dropping that table.
    await dataSource.query(
      'TRUNCATE TABLE "ledger_entries", "commissions", "top_ups", "holds", "wallets", "users" RESTART IDENTITY CASCADE',
    );

    // Undo until top_ups is gone; new migrations must not change this contract.
    for (let remaining = dataSource.migrations.length; remaining > 0; remaining -= 1) {
      const topUps = await dataSource.query(
        `SELECT to_regclass('public.top_ups') AS name`,
      );
      if (topUps[0]?.name === null) {
        break;
      }
      await dataSource.undoLastMigration();
    }

    const topUpsAfterDown = await dataSource.query(
      `SELECT to_regclass('public.top_ups') AS name`,
    );
    expect(topUpsAfterDown[0]?.name).toBeNull();

    const topUpForeignKeyAfterDown = await dataSource.query(
      `SELECT conname FROM pg_constraint
       WHERE conname = 'fk_ledger_entries_topup_id'`,
    );
    expect(topUpForeignKeyAfterDown).toHaveLength(0);

    const holdsAfterDown = await dataSource.query(
      `SELECT to_regclass('public.holds') AS name`,
    );
    expect(holdsAfterDown[0]?.name).toBe('holds');

    const triggerAfterDown = await dataSource.query(
      `SELECT tgname FROM pg_trigger
       WHERE tgname = 'trg_ledger_entries_immutable'`,
    );
    expect(triggerAfterDown).toHaveLength(1);

    await dataSource.runMigrations();

    const topUpsAfterUp = await dataSource.query(
      `SELECT to_regclass('public.top_ups') AS name`,
    );
    expect(topUpsAfterUp[0]?.name).toBe('top_ups');

    const topUpForeignKeyAfterUp = await dataSource.query(
      `SELECT conname FROM pg_constraint
       WHERE conname = 'fk_ledger_entries_topup_id'`,
    );
    expect(topUpForeignKeyAfterUp).toHaveLength(1);
  });
});
