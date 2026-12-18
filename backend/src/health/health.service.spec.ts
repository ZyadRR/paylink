import type { DataSource } from 'typeorm';
import type { EventBus } from '../events/event-bus';
import { HealthService } from './health.service';

const build = (dbOk: boolean, brokerUp: boolean) =>
  new HealthService(
    {
      query: dbOk
        ? jest.fn().mockResolvedValue([{ '?column?': 1 }])
        : jest.fn().mockRejectedValue(new Error('db down')),
    } as unknown as DataSource,
    { isConnected: () => brokerUp } as unknown as EventBus,
  );

describe('HealthService', () => {
  it('is ok when database and broker are up', async () => {
    expect(await build(true, true).check()).toMatchObject({
      status: 'ok',
      database: 'up',
      broker: 'up',
    });
  });

  it('is degraded, not down, when only the broker is missing', async () => {
    expect(await build(true, false).check()).toMatchObject({
      status: 'degraded',
      broker: 'down',
    });
  });

  it('is down when the database is unreachable', async () => {
    expect(await build(false, true).check()).toMatchObject({
      status: 'down',
      database: 'down',
    });
  });
});
