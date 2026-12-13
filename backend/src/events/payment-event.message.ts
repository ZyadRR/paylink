export const EVENTS_EXCHANGE = 'paylink.events';

export type PaymentEventType =
  | 'PaymentCompleted'
  | 'PaymentFailed'
  | 'PaymentUnknown';

export const PAYMENT_ROUTING_KEYS: Record<PaymentEventType, string> = {
  PaymentCompleted: 'payment.completed',
  PaymentFailed: 'payment.failed',
  PaymentUnknown: 'payment.unknown',
};

export const ALL_PAYMENT_ROUTING_KEYS = Object.values(PAYMENT_ROUTING_KEYS);

/**
 * The wire format of a payment lifecycle event. It is a plain JSON snapshot,
 * so consumers (Notifications, Reconciliation) never import the Payment entity.
 */
export interface PaymentEventMessage {
  eventId: string;
  type: PaymentEventType;
  occurredAt: string;
  payment: {
    paymentReference: string;
    customerId: string;
    agentId: string | null;
    billerCode: string;
    serviceCode: string;
    accountReference: string;
    billerTransactionId: string | null;
    amount: string;
    feeAmount: string;
    totalAmount: string;
    status: string;
    failureCode: string | null;
    failureMessage: string | null;
  };
}
