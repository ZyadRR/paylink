import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  PaymentDomainEvent,
  PaymentEventPublisher,
} from '../payments/payment-events';
import { EVENT_BUS, type EventBus } from './event-bus';
import {
  PAYMENT_ROUTING_KEYS,
  type PaymentEventMessage,
} from './payment-event.message';

/**
 * Plugs into Student 2's PAYMENT_EVENT_PUBLISHER port. Publishing is
 * best-effort on purpose: a broker outage must never fail or roll back a
 * payment. The failure is logged so it can be replayed from the payments table.
 */
@Injectable()
export class BrokerPaymentEventPublisher implements PaymentEventPublisher {
  private readonly logger = new Logger(BrokerPaymentEventPublisher.name);

  constructor(@Inject(EVENT_BUS) private readonly bus: EventBus) {}

  async publish(event: PaymentDomainEvent): Promise<void> {
    const { payment } = event;
    const message: PaymentEventMessage = {
      eventId: randomUUID(),
      type: event.type,
      occurredAt: new Date().toISOString(),
      payment: {
        paymentReference: payment.paymentReference,
        customerId: payment.customerId,
        agentId: payment.agentId,
        billerCode: payment.billerCode,
        serviceCode: payment.serviceCode,
        accountReference: payment.accountReference,
        billerTransactionId: payment.billerTransactionId,
        amount: payment.amount,
        feeAmount: payment.feeAmount,
        totalAmount: payment.totalAmount,
        status: payment.status,
        failureCode: payment.failureCode,
        failureMessage: payment.failureMessage,
      },
    };
    try {
      await this.bus.publish(PAYMENT_ROUTING_KEYS[event.type], message);
    } catch (error) {
      this.logger.error(
        `Could not publish ${event.type} for ${payment.paymentReference}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
