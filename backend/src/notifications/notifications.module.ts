import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../accounts/entities/user.entity';
import { EmailChannel, PushChannel, SmsChannel } from './channels/channels';
import {
  SimulatedEmailProvider,
  SimulatedPushProvider,
  SimulatedSmsProvider,
} from './channels/providers';
import type { NotificationOptions } from './domain/notification.types';
import { Notification } from './entities/notification.entity';
import { NotificationsConsumer } from './notifications.consumer';
import { NotificationsService } from './notifications.service';
import {
  NOTIFICATION_OBSERVERS,
  NOTIFICATION_OPTIONS,
  NOTIFICATION_REPOSITORY,
  RECIPIENT_RESOLVER,
} from './notifications.tokens';
import { TypeOrmNotificationRepository } from './repositories/typeorm-notification.repository';
import { TypeOrmRecipientResolver } from './repositories/typeorm-recipient.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, User])],
  providers: [
    NotificationsService,
    NotificationsConsumer,
    SimulatedSmsProvider,
    SimulatedEmailProvider,
    SimulatedPushProvider,
    {
      provide: NOTIFICATION_REPOSITORY,
      useClass: TypeOrmNotificationRepository,
    },
    { provide: RECIPIENT_RESOLVER, useClass: TypeOrmRecipientResolver },
    {
      provide: NOTIFICATION_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): NotificationOptions => ({
        maxAttempts: 3,
        retryDelaysMs: (
          config.get<string>('NOTIFICATION_RETRY_DELAYS_MS') ?? '1000,5000'
        )
          .split(',')
          .map((value) => Number(value.trim()))
          .filter((value) => Number.isFinite(value) && value >= 0),
      }),
    },
    // To add a channel: write the observer, add it to this list. Nothing else changes.
    {
      provide: NOTIFICATION_OBSERVERS,
      inject: [
        SimulatedSmsProvider,
        SimulatedEmailProvider,
        SimulatedPushProvider,
      ],
      useFactory: (
        sms: SimulatedSmsProvider,
        email: SimulatedEmailProvider,
        push: SimulatedPushProvider,
      ) => [
        new SmsChannel(sms),
        new EmailChannel(email),
        new PushChannel(push),
      ],
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
