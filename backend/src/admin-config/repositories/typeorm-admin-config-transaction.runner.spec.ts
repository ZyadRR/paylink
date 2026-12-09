import type { DataSource, EntityManager } from 'typeorm';
import { TypeOrmAdminConfigTransactionRunner } from './typeorm-admin-config-transaction.runner';

describe('TypeOrmAdminConfigTransactionRunner', () => {
  it('runs the work inside the DataSource transaction manager and returns its result', async () => {
    const manager = { id: 'admin-config-tx' } as unknown as EntityManager;
    const dataSource = {
      transaction: jest.fn(
        async (work: (m: EntityManager) => Promise<unknown>) => work(manager),
      ),
    } as unknown as DataSource;
    const runner = new TypeOrmAdminConfigTransactionRunner(dataSource);

    await expect(runner.run(async (tx) => ({ manager: tx }))).resolves.toEqual({
      manager,
    });
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });
});
