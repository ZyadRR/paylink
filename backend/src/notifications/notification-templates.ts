import type { PaymentEventMessage } from '../events/payment-event.message';
import type { NotificationChannelName } from './domain/notification.types';

type Template = (event: PaymentEventMessage) => {
  subject: string;
  body: string;
};

const egp = (value: string) => `${value} EGP`;

const COMPLETED: Template = ({ payment }) => ({
  subject: 'Payment successful',
  body: `Your ${payment.serviceCode.toLowerCase()} payment of ${egp(payment.amount)} (fee ${egp(payment.feeAmount)}) to ${payment.billerCode} succeeded. Ref ${payment.paymentReference}.`,
});

const FAILED: Template = ({ payment }) => ({
  subject: 'Payment failed',
  body: `Your payment of ${egp(payment.amount)} to ${payment.billerCode} failed${payment.failureMessage ? `: ${payment.failureMessage}` : ''}. Your funds are released. Ref ${payment.paymentReference}.`,
});

const UNKNOWN: Template = ({ payment }) => ({
  subject: 'Payment is being verified',
  body: `We have not received a final answer from ${payment.billerCode} for your payment of ${egp(payment.amount)}. Your funds stay on hold until we confirm. Ref ${payment.paymentReference}.`,
});

/**
 * Templates live here, per event and channel. A missing entry means that
 * channel does not notify for that event. Unknown payments only use SMS and
 * push, e-mail is reserved for final results.
 */
export const NOTIFICATION_TEMPLATES: Record<
  PaymentEventMessage['type'],
  Partial<Record<NotificationChannelName, Template>>
> = {
  PaymentCompleted: { SMS: COMPLETED, EMAIL: COMPLETED, PUSH: COMPLETED },
  PaymentFailed: { SMS: FAILED, EMAIL: FAILED, PUSH: FAILED },
  PaymentUnknown: { SMS: UNKNOWN, PUSH: UNKNOWN },
};
