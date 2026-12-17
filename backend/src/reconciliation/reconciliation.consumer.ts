import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../events/event-bus';
import {
  ALL_PAYMENT_ROUTING_KEYS,
  type PaymentEventMessage,
} from '../events/payment-event.message';
import { ReconciliationService } from './reconciliation.service';

export const RECONCILIATION_QUEUE = 'paylink.reconciliation';

@Injectable()
export class ReconciliationConsumer implements OnModuleInit {
  constructor(
    @Inject(EVENT_BUS) private readonly bus: EventBus,
    private readonly reconciliation: ReconciliationService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.bus.subscribe(
      RECONCILIATION_QUEUE,
      ALL_PAYMENT_ROUTING_KEYS,
      (message) =>
        this.reconciliation.recordPaymentEvent(message as PaymentEventMessage),
    );
  }
}
