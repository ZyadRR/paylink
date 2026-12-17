import type { PaymentEventMessage } from '../../events/payment-event.message';
import { EmailChannel, PushChannel, SmsChannel } from './channels';

const base = {
  eventId: 'e',
  occurredAt: '2026-12-13T10:00:00.000Z',
  payment: {
    paymentReference: 'PAY-9',
    customerId: '1',
    agentId: null,
    billerCode: 'AQUACO',
    serviceCode: 'WATER',
    accountReference: 'acc',
    billerTransactionId: null,
    amount: '50.00',
    feeAmount: '2.50',
    totalAmount: '52.50',
    status: 'FAILED',
    failureCode: 'AMOUNT_TOO_HIGH',
    failureMessage: 'Amount exceeds bill',
  },
};

describe('notification channels', () => {
  const provider = { send: jest.fn().mockResolvedValue(undefined) };
  const sms = new SmsChannel(provider);
  const email = new EmailChannel(provider);
  const push = new PushChannel(provider);
  const recipient = { userId: '1', phone: '+2010', email: 'a@b.c' };

  it('addresses each channel with the right contact', () => {
    expect(sms.address(recipient)).toBe('+2010');
    expect(email.address(recipient)).toBe('a@b.c');
    expect(push.address(recipient)).toBe('user:1');
  });

  it('renders a failure message with the biller reason and payment reference', () => {
    const event: PaymentEventMessage = { ...base, type: 'PaymentFailed' };
    const { body } = sms.render(event);
    expect(body).toContain('Amount exceeds bill');
    expect(body).toContain('PAY-9');
    expect(body).toContain('released');
  });

  it('does not send e-mail for an Unknown payment', () => {
    const event: PaymentEventMessage = { ...base, type: 'PaymentUnknown' };
    expect(email.wants(event)).toBe(false);
    expect(sms.wants(event)).toBe(true);
    expect(() => email.render(event)).toThrow('no template');
  });

  it('delegates delivery to the provider', async () => {
    await sms.deliver({ to: '+2010', subject: 's', body: 'b' });
    expect(provider.send).toHaveBeenCalledWith('+2010', 's', 'b');
  });
});
