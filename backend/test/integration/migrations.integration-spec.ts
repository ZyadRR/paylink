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

  it('runs the latest migration up, down, then up again', async () => {
    const holdsBefore = await dataSource.query(
      `SELECT to_regclass('public.holds') AS name`,
    );
    expect(holdsBefore[0]?.name).toBe('holds');

    const triggerBefore = await dataSource.query(
      `SELECT tgname FROM pg_trigger
       WHERE tgname = 'trg_ledger_entries_immutable'`,
    );
    expect(triggerBefore).toHaveLength(1);

    await dataSource.undoLastMigration();

    const holdsAfterDown = await dataSource.query(
      `SELECT to_regclass('public.holds') AS name`,
    );
    expect(holdsAfterDown[0]?.name).toBeNull();

    const triggerAfterDown = await dataSource.query(
      `SELECT tgname FROM pg_trigger
       WHERE tgname = 'trg_ledger_entries_immutable'`,
    );
    expect(triggerAfterDown).toHaveLength(0);

    await dataSource.runMigrations();

    const holdsAfterUp = await dataSource.query(
      `SELECT to_regclass('public.holds') AS name`,
    );
    expect(holdsAfterUp[0]?.name).toBe('holds');

    const triggerAfterUp = await dataSource.query(
      `SELECT tgname FROM pg_trigger
       WHERE tgname = 'trg_ledger_entries_immutable'`,
    );
    expect(triggerAfterUp).toHaveLength(1);
  });
});
