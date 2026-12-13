import type { PaymentEventMessage } from '../../events/payment-event.message';

export type NotificationChannelName = 'SMS' | 'EMAIL' | 'PUSH';
export type NotificationStatus = 'PENDING' | 'SENT' | 'UNDELIVERED';

export interface Recipient {
  userId: string;
  phone: string | null;
  email: string | null;
}

export interface RecipientResolver {
  resolve(customerId: string): Promise<Recipient | null>;
}

export interface OutgoingNotification {
  to: string;
  subject: string;
  body: string;
}

/** Observer: every channel watches payment events and decides if it cares. */
export interface PaymentEventObserver {
  readonly channel: NotificationChannelName;
  wants(event: PaymentEventMessage): boolean;
  address(recipient: Recipient): string | null;
  render(event: PaymentEventMessage): { subject: string; body: string };
  /** Throws when the provider fails. */
  deliver(notification: OutgoingNotification): Promise<void>;
}

export interface NotificationRecord {
  id: string;
  paymentReference: string;
  eventType: string;
  channel: NotificationChannelName;
  recipient: string;
  subject: string;
  body: string;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateNotificationInput {
  paymentReference: string;
  eventType: string;
  channel: NotificationChannelName;
  recipient: string;
  subject: string;
  body: string;
}

export interface NotificationRepository {
  /** Returns null when this (payment, event, channel) was already recorded. */
  createIfAbsent(
    input: CreateNotificationInput,
  ): Promise<NotificationRecord | null>;
  update(
    id: string,
    patch: Partial<
      Pick<NotificationRecord, 'status' | 'attempts' | 'lastError'>
    >,
  ): Promise<void>;
  findByPaymentReference(
    paymentReference: string,
  ): Promise<NotificationRecord[]>;
}

export interface NotificationOptions {
  maxAttempts: number;
  /** Delay before attempt 2, 3, ... in ms. The last value repeats. */
  retryDelaysMs: number[];
}
