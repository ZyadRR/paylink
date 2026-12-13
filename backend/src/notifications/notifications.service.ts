import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PaymentEventMessage } from '../events/payment-event.message';
import type {
  NotificationOptions,
  NotificationRepository,
  PaymentEventObserver,
  RecipientResolver,
} from './domain/notification.types';
import {
  NOTIFICATION_OBSERVERS,
  NOTIFICATION_OPTIONS,
  NOTIFICATION_REPOSITORY,
  RECIPIENT_RESOLVER,
} from './notifications.tokens';

/**
 * Observer pattern: this service is the subject, each channel is an observer.
 * A new channel only has to implement PaymentEventObserver and be registered
 * in NotificationsModule. Nothing here changes.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(NOTIFICATION_REPOSITORY)
    private readonly repository: NotificationRepository,
    @Inject(RECIPIENT_RESOLVER)
    private readonly recipients: RecipientResolver,
    @Inject(NOTIFICATION_OPTIONS)
    private readonly options: NotificationOptions,
    @Inject(NOTIFICATION_OBSERVERS)
    private readonly observers: PaymentEventObserver[],
  ) {}

  /** Never throws: a notification problem must not affect the payment. */
  async handle(event: PaymentEventMessage): Promise<void> {
    try {
      const recipient = await this.recipients.resolve(
        event.payment.customerId,
      );
      if (!recipient) {
        this.logger.warn(
          `No recipient for customer ${event.payment.customerId}; skipping ${event.type}`,
        );
        return;
      }

      await Promise.all(
        this.observers
          .filter((observer) => observer.wants(event))
          .map(async (observer) => {
            const to = observer.address(recipient);
            if (!to) return;
            await this.dispatch(observer, event, to);
          }),
      );
    } catch (error) {
      this.logger.error(
        `Notification handling failed for ${event.payment.paymentReference}: ${this.messageOf(error)}`,
      );
    }
  }

  getForPayment(paymentReference: string) {
    return this.repository.findByPaymentReference(paymentReference);
  }

  private async dispatch(
    observer: PaymentEventObserver,
    event: PaymentEventMessage,
    to: string,
  ): Promise<void> {
    const content = observer.render(event);
    const record = await this.repository.createIfAbsent({
      paymentReference: event.payment.paymentReference,
      eventType: event.type,
      channel: observer.channel,
      recipient: to,
      subject: content.subject,
      body: content.body,
    });
    if (!record) {
      return; // already handled: the broker redelivered the event
    }

    let lastError = '';
    for (let attempt = 1; attempt <= this.options.maxAttempts; attempt++) {
      try {
        await observer.deliver({ to, ...content });
        await this.repository.update(record.id, {
          status: 'SENT',
          attempts: attempt,
          lastError: null,
        });
        return;
      } catch (error) {
        lastError = this.messageOf(error);
        await this.repository.update(record.id, {
          attempts: attempt,
          lastError,
        });
        if (attempt < this.options.maxAttempts) {
          await this.sleep(this.delayBefore(attempt + 1));
        }
      }
    }

    await this.repository.update(record.id, { status: 'UNDELIVERED' });
    this.logger.warn(
      `${observer.channel} for ${event.payment.paymentReference} is UNDELIVERED after ${this.options.maxAttempts} attempts: ${lastError}`,
    );
  }

  private delayBefore(attempt: number): number {
    const delays = this.options.retryDelaysMs;
    if (delays.length === 0) return 0;
    return delays[Math.min(attempt - 2, delays.length - 1)];
  }

  private sleep(ms: number): Promise<void> {
    return ms > 0
      ? new Promise((resolve) => setTimeout(resolve, ms))
      : Promise.resolve();
  }

  private messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
