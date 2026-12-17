import { Payment } from './entities/payment.entity';
export type PaymentDomainEvent =
  | { type: 'PaymentCompleted'; payment: Payment }
  | { type: 'PaymentFailed'; payment: Payment }
  | { type: 'PaymentUnknown'; payment: Payment };
export interface PaymentEventPublisher {
  publish(event: PaymentDomainEvent): Promise<void>;
}
export const PAYMENT_EVENT_PUBLISHER = Symbol('PAYMENT_EVENT_PUBLISHER');
