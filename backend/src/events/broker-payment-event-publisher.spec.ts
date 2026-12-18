import { Payment } from '../payments/entities/payment.entity';
import { PaymentStatus } from '../payments/payment-status.enum';
import { BrokerPaymentEventPublisher } from './broker-payment-event-publisher';
import { InMemoryEventBus } from './in-memory-event-bus';

function payment(): Payment {
  return Object.assign(new Payment(), {
    paymentReference: 'PAY-1',
    customerId: '7',
    agentId: null,
    billerCode: 'AQUACO',
    serviceCode: 'WATER',
    accountReference: 'acc-1',
    billerTransactionId: null,
    amount: '80.00',
    feeAmount: '2.50',
    totalAmount: '82.50',
    status: PaymentStatus.FAILED,
    failureCode: 'AMOUNT_TOO_HIGH',
    failureMessage: 'too high',
  });
}

describe('BrokerPaymentEventPublisher', () => {
  it('publishes a JSON snapshot under the matching routing key', async () => {
    const bus = new InMemoryEventBus();
    const received: unknown[] = [];
    await bus.subscribe('q', ['payment.failed'], (m) => {
      received.push(m);
      return Promise.resolve();
    });

    await new BrokerPaymentEventPublisher(bus).publish({
      type: 'PaymentFailed',
      payment: payment(),
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: 'PaymentFailed',
      payment: { paymentReference: 'PAY-1', totalAmount: '82.50' },
    });
  });

  // Hard case #5 (second half): the payment must not fail when the broker is down.
  it('does not throw when the broker is down', async () => {
    const bus = new InMemoryEventBus();
    jest.spyOn(bus, 'publish').mockRejectedValue(new Error('broker down'));

    await expect(
      new BrokerPaymentEventPublisher(bus).publish({
        type: 'PaymentCompleted',
        payment: payment(),
      }),
    ).resolves.toBeUndefined();
  });
});
