import type { PaymentEventMessage } from '../events/payment-event.message';
import type {
  CreateNotificationInput,
  NotificationChannelName,
  NotificationRecord,
  NotificationRepository,
  PaymentEventObserver,
  Recipient,
  RecipientResolver,
} from './domain/notification.types';
import { NotificationsService } from './notifications.service';

class InMemoryNotificationRepository implements NotificationRepository {
  records: NotificationRecord[] = [];

  createIfAbsent(input: CreateNotificationInput) {
    const exists = this.records.some(
      (r) =>
        r.paymentReference === input.paymentReference &&
        r.eventType === input.eventType &&
        r.channel === input.channel,
    );
    if (exists) return Promise.resolve(null);
    const record: NotificationRecord = {
      ...input,
      id: String(this.records.length + 1),
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.records.push(record);
    return Promise.resolve(record);
  }

  update(
    id: string,
    patch: Partial<
      Pick<NotificationRecord, 'status' | 'attempts' | 'lastError'>
    >,
  ) {
    const record = this.records.find((r) => r.id === id)!;
    Object.assign(record, patch);
    return Promise.resolve();
  }

  findByPaymentReference(paymentReference: string) {
    return Promise.resolve(
      this.records.filter((r) => r.paymentReference === paymentReference),
    );
  }

  byChannel(channel: NotificationChannelName) {
    return this.records.find((r) => r.channel === channel)!;
  }
}

function makeObserver(
  channel: NotificationChannelName,
  deliver: jest.Mock = jest.fn().mockResolvedValue(undefined),
): PaymentEventObserver & { deliver: jest.Mock } {
  return {
    channel,
    wants: () => true,
    address: (r: Recipient) =>
      channel === 'SMS' ? r.phone : channel === 'EMAIL' ? r.email : r.userId,
    render: (e: PaymentEventMessage) => ({
      subject: `${channel} ${e.type}`,
      body: `${channel} body ${e.payment.paymentReference}`,
    }),
    deliver,
  };
}

function event(type: PaymentEventMessage['type'] = 'PaymentCompleted') {
  return {
    eventId: 'evt-1',
    type,
    occurredAt: '2026-12-13T10:00:00.000Z',
    payment: {
      paymentReference: 'PAY-1',
      customerId: '7',
      agentId: null,
      billerCode: 'ELECTROCO',
      serviceCode: 'ELECTRICITY',
      accountReference: '123',
      billerTransactionId: 'B-1',
      amount: '100.00',
      feeAmount: '2.50',
      totalAmount: '102.50',
      status: type === 'PaymentFailed' ? 'FAILED' : 'COMPLETED',
      failureCode: null,
      failureMessage: null,
    },
  } satisfies PaymentEventMessage;
}

describe('NotificationsService', () => {
  const recipient: Recipient = {
    userId: '7',
    phone: '+201000000007',
    email: 'u7@example.com',
  };
  let repo: InMemoryNotificationRepository;
  let resolver: RecipientResolver;

  const build = (observers: PaymentEventObserver[]) =>
    new NotificationsService(
      repo,
      resolver,
      { maxAttempts: 3, retryDelaysMs: [0, 0] },
      observers,
    );

  beforeEach(() => {
    repo = new InMemoryNotificationRepository();
    resolver = { resolve: jest.fn().mockResolvedValue(recipient) };
  });

  it('notifies every channel that wants the event and marks them SENT', async () => {
    const sms = makeObserver('SMS');
    const email = makeObserver('EMAIL');
    const push = makeObserver('PUSH');

    await build([sms, email, push]).handle(event());

    expect(repo.records.map((r) => [r.channel, r.status])).toEqual([
      ['SMS', 'SENT'],
      ['EMAIL', 'SENT'],
      ['PUSH', 'SENT'],
    ]);
    expect(sms.deliver).toHaveBeenCalledWith(
      expect.objectContaining({ to: recipient.phone }),
    );
  });

  // Hard case #5: SMS provider is down, payment still completes, SMS is
  // retried 3 times and then marked UNDELIVERED. Other channels are unaffected.
  it('retries a failing SMS 3 times then marks it UNDELIVERED without throwing', async () => {
    const smsDeliver = jest
      .fn()
      .mockRejectedValue(new Error('SMS provider down'));
    const sms = makeObserver('SMS', smsDeliver);
    const email = makeObserver('EMAIL');

    await expect(build([sms, email]).handle(event())).resolves.toBeUndefined();

    expect(smsDeliver).toHaveBeenCalledTimes(3);
    const smsRecord = repo.byChannel('SMS');
    expect(smsRecord.status).toBe('UNDELIVERED');
    expect(smsRecord.attempts).toBe(3);
    expect(smsRecord.lastError).toBe('SMS provider down');
    expect(repo.byChannel('EMAIL').status).toBe('SENT');
  });

  it('stops retrying as soon as a retry succeeds', async () => {
    const deliver = jest
      .fn()
      .mockRejectedValueOnce(new Error('blip'))
      .mockResolvedValueOnce(undefined);

    await build([makeObserver('SMS', deliver)]).handle(event());

    expect(deliver).toHaveBeenCalledTimes(2);
    expect(repo.byChannel('SMS')).toMatchObject({
      status: 'SENT',
      attempts: 2,
    });
  });

  it('ignores a redelivered event instead of sending twice', async () => {
    const sms = makeObserver('SMS');
    const service = build([sms]);

    await service.handle(event());
    await service.handle(event());

    expect(sms.deliver).toHaveBeenCalledTimes(1);
    expect(repo.records).toHaveLength(1);
  });

  it('skips observers that do not want the event', async () => {
    const sms = { ...makeObserver('SMS'), wants: () => false };

    await build([sms]).handle(event('PaymentUnknown'));

    expect(sms.deliver).not.toHaveBeenCalled();
    expect(repo.records).toHaveLength(0);
  });

  it('skips a channel when the recipient has no address for it', async () => {
    resolver = {
      resolve: jest.fn().mockResolvedValue({ ...recipient, phone: null }),
    };
    const sms = makeObserver('SMS');

    await build([sms]).handle(event());

    expect(sms.deliver).not.toHaveBeenCalled();
  });

  it('does nothing when the recipient cannot be resolved', async () => {
    resolver = { resolve: jest.fn().mockResolvedValue(null) };
    const sms = makeObserver('SMS');

    await build([sms]).handle(event());

    expect(sms.deliver).not.toHaveBeenCalled();
  });
});
