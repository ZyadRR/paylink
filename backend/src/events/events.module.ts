import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PAYMENT_EVENT_PUBLISHER } from '../payments/payment-events';
import { BrokerPaymentEventPublisher } from './broker-payment-event-publisher';
import { EVENT_BUS } from './event-bus';
import { InMemoryEventBus } from './in-memory-event-bus';
import { RabbitMqEventBus } from './rabbitmq-event-bus';

@Global()
@Module({
  providers: [
    {
      provide: EVENT_BUS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.get<string>('RABBITMQ_URL');
        if (!url) {
          new Logger('EventsModule').warn(
            'RABBITMQ_URL is not set; using the in-memory event bus',
          );
          return new InMemoryEventBus();
        }
        return new RabbitMqEventBus(url);
      },
    },
    BrokerPaymentEventPublisher,
    {
      provide: PAYMENT_EVENT_PUBLISHER,
      useExisting: BrokerPaymentEventPublisher,
    },
  ],
  exports: [EVENT_BUS, PAYMENT_EVENT_PUBLISHER],
})
export class EventsModule {}
