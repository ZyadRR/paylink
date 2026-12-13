import type { Recipient } from '../domain/notification.types';
import { TemplateChannel } from './template-channel';

export class SmsChannel extends TemplateChannel {
  readonly channel = 'SMS' as const;
  address(recipient: Recipient) {
    return recipient.phone;
  }
}

export class EmailChannel extends TemplateChannel {
  readonly channel = 'EMAIL' as const;
  address(recipient: Recipient) {
    return recipient.email;
  }
}

export class PushChannel extends TemplateChannel {
  readonly channel = 'PUSH' as const;
  address(recipient: Recipient) {
    return `user:${recipient.userId}`;
  }
}
