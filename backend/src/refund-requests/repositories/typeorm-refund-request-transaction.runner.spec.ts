import type { DataSource, EntityManager } from 'typeorm';
import { TypeOrmRefundRequestTransactionRunner } from './typeorm-refund-request-transaction.runner';

describe('TypeOrmRefundRequestTransactionRunner', () => {
  it('runs the work inside the DataSource transaction manager and returns its result', async () => {
    const manager = { id: 'refund-request-tx' } as unknown as EntityManager;
    const dataSource = {
      transaction: jest.fn(
        async (work: (m: EntityManager) => Promise<unknown>) => work(manager),
      ),
    } as unknown as DataSource;
    const runner = new TypeOrmRefundRequestTransactionRunner(dataSource);

    await expect(runner.run(async (tx) => ({ manager: tx }))).resolves.toEqual({
      manager,
    });
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });
});
