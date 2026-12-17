import type { PaymentEventMessage } from '../../events/payment-event.message';
import type {
  NotificationChannelName,
  OutgoingNotification,
  PaymentEventObserver,
  Recipient,
} from '../domain/notification.types';
import { NOTIFICATION_TEMPLATES } from '../notification-templates';
import type { NotificationProvider } from './providers';

export abstract class TemplateChannel implements PaymentEventObserver {
  abstract readonly channel: NotificationChannelName;
  abstract address(recipient: Recipient): string | null;

  constructor(private readonly provider: NotificationProvider) {}

  wants(event: PaymentEventMessage): boolean {
    return Boolean(NOTIFICATION_TEMPLATES[event.type][this.channel]);
  }

  render(event: PaymentEventMessage) {
    const template = NOTIFICATION_TEMPLATES[event.type][this.channel];
    if (!template) {
      throw new Error(`${this.channel} has no template for ${event.type}`);
    }
    return template(event);
  }

  deliver(notification: OutgoingNotification): Promise<void> {
    return this.provider.send(
      notification.to,
      notification.subject,
      notification.body,
    );
  }
}
