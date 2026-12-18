import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../events/event-bus';
import {
  ALL_PAYMENT_ROUTING_KEYS,
  type PaymentEventMessage,
} from '../events/payment-event.message';
import { NotificationsService } from './notifications.service';

export const NOTIFICATIONS_QUEUE = 'paylink.notifications';

/** Broker side of Notifications: its own durable queue, so it works at its own pace. */
@Injectable()
export class NotificationsConsumer implements OnModuleInit {
  constructor(
    @Inject(EVENT_BUS) private readonly bus: EventBus,
    private readonly notifications: NotificationsService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.bus.subscribe(
      NOTIFICATIONS_QUEUE,
      ALL_PAYMENT_ROUTING_KEYS,
      (message) => this.notifications.handle(message as PaymentEventMessage),
    );
  }
}
