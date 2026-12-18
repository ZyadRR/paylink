import { RabbitMqEventBus } from '../../src/events/rabbitmq-event-bus';

const url = process.env.RABBITMQ_URL ?? 'amqp://paylink:paylink@localhost:5672';

async function waitFor(check: () => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('RabbitMqEventBus (real broker)', () => {
  const bus = new RabbitMqEventBus(url);

  beforeAll(async () => {
    bus.onModuleInit();
    await waitFor(() => bus.isConnected());
  });
  afterAll(async () => {
    await bus.onApplicationShutdown();
  });

  it('delivers a published message to a queue bound to its routing key only', async () => {
    const suffix = Date.now();
    const got: unknown[] = [];
    const other: unknown[] = [];
    await bus.subscribe(`test.a.${suffix}`, ['payment.completed'], (m) => {
      got.push(m);
      return Promise.resolve();
    });
    await bus.subscribe(`test.b.${suffix}`, ['payment.failed'], (m) => {
      other.push(m);
      return Promise.resolve();
    });

    await bus.publish('payment.completed', { ref: 'PAY-1' });
    await waitFor(() => got.length > 0);

    expect(got).toEqual([{ ref: 'PAY-1' }]);
    expect(other).toEqual([]);
  });

  it('dead-letters a message whose handler throws', async () => {
    const suffix = Date.now();
    let calls = 0;
    await bus.subscribe(`test.fail.${suffix}`, ['payment.unknown'], () => {
      calls++;
      return Promise.reject(new Error('boom'));
    });

    await bus.publish('payment.unknown', { ref: 'PAY-2' });
    await waitFor(() => calls > 0);
    await new Promise((r) => setTimeout(r, 500));

    expect(calls).toBe(1); // not redelivered in a loop
  });

  it('rejects publish when not connected', async () => {
    const offline = new RabbitMqEventBus('amqp://paylink:paylink@localhost:1');
    await expect(offline.publish('k', {})).rejects.toThrow('not connected');
  });
});
