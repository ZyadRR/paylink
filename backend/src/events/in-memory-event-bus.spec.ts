import { InMemoryEventBus } from './in-memory-event-bus';

describe('InMemoryEventBus', () => {
  it('delivers only to subscribers bound to the routing key', async () => {
    const bus = new InMemoryEventBus();
    const completed = jest.fn().mockResolvedValue(undefined);
    const failed = jest.fn().mockResolvedValue(undefined);
    await bus.subscribe('a', ['payment.completed'], completed);
    await bus.subscribe('b', ['payment.failed'], failed);

    await bus.publish('payment.completed', { n: 1 });

    expect(completed).toHaveBeenCalledWith({ n: 1 });
    expect(failed).not.toHaveBeenCalled();
  });

  it('delivers a JSON copy, like a real broker', async () => {
    const bus = new InMemoryEventBus();
    const handler = jest.fn().mockResolvedValue(undefined);
    await bus.subscribe('a', ['k'], handler);
    const original = { when: new Date('2026-12-13T00:00:00Z') };

    await bus.publish('k', original);

    expect(handler).toHaveBeenCalledWith({ when: '2026-12-13T00:00:00.000Z' });
  });

  it('reports itself as connected', () => {
    expect(new InMemoryEventBus().isConnected()).toBe(true);
  });
});
