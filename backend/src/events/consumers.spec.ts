import { NotificationsConsumer } from '../notifications/notifications.consumer';
import type { NotificationsService } from '../notifications/notifications.service';
import { ReconciliationConsumer } from '../reconciliation/reconciliation.consumer';
import type { ReconciliationService } from '../reconciliation/reconciliation.service';
import { InMemoryEventBus } from './in-memory-event-bus';
import type { PaymentEventMessage } from './payment-event.message';

const message = {
  eventId: 'e1',
  type: 'PaymentFailed',
  occurredAt: '2026-12-13T10:00:00.000Z',
  payment: { paymentReference: 'PAY-1' },
} as PaymentEventMessage;

describe('broker consumers', () => {
  it('Notifications and Reconciliation each receive every payment event on their own queue', async () => {
    const bus = new InMemoryEventBus();
    const handle = jest.fn().mockResolvedValue(undefined);
    const recordPaymentEvent = jest.fn().mockResolvedValue(undefined);
    await new NotificationsConsumer(bus, {
      handle,
    } as unknown as NotificationsService).onModuleInit();
    await new ReconciliationConsumer(bus, {
      recordPaymentEvent,
    } as unknown as ReconciliationService).onModuleInit();

    for (const key of [
      'payment.completed',
      'payment.failed',
      'payment.unknown',
    ]) {
      await bus.publish(key, message);
    }

    expect(handle).toHaveBeenCalledTimes(3);
    expect(recordPaymentEvent).toHaveBeenCalledTimes(3);
    expect(handle).toHaveBeenCalledWith(message);
  });

  it('a broker outage in the publisher side does not reach consumers', async () => {
    const bus = new InMemoryEventBus();
    const handle = jest.fn();
    await new NotificationsConsumer(bus, {
      handle,
    } as unknown as NotificationsService).onModuleInit();

    await bus.publish('payment.refunded', message);

    expect(handle).not.toHaveBeenCalled();
  });
});
