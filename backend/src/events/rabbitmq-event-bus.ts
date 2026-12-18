import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import * as amqp from 'amqplib';
import type { EventBus, EventHandler } from './event-bus';
import { EVENTS_EXCHANGE } from './payment-event.message';

const DEAD_LETTER_EXCHANGE = 'paylink.events.dlx';
const DEAD_LETTER_QUEUE = 'paylink.dead-letter';
const RECONNECT_DELAY_MS = 2000;

interface Subscription {
  queue: string;
  routingKeys: string[];
  handler: EventHandler;
}

/**
 * RabbitMQ topic exchange with durable queues, persistent messages, publisher
 * confirms and a dead-letter queue. The connection is opened in the background
 * and re-opened after a drop, so the API still starts when the broker is late.
 */
@Injectable()
export class RabbitMqEventBus
  implements EventBus, OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(RabbitMqEventBus.name);
  private connection: amqp.ChannelModel | null = null;
  private publishChannel: amqp.ConfirmChannel | null = null;
  private readonly subscriptions: Subscription[] = [];
  private closing = false;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(private readonly url: string) {}

  onModuleInit(): void {
    void this.connect();
  }

  async onApplicationShutdown(): Promise<void> {
    this.closing = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    try {
      await this.publishChannel?.close();
      await this.connection?.close();
    } catch {
      // already closed
    }
  }

  isConnected(): boolean {
    return this.connection !== null && this.publishChannel !== null;
  }

  async publish(routingKey: string, message: unknown): Promise<void> {
    const channel = this.publishChannel;
    if (!channel) {
      throw new Error('Event bus is not connected');
    }
    const content = Buffer.from(JSON.stringify(message));
    await new Promise<void>((resolve, reject) => {
      channel.publish(
        EVENTS_EXCHANGE,
        routingKey,
        content,
        { persistent: true, contentType: 'application/json' },
        (error) => (error ? reject(error as Error) : resolve()),
      );
    });
  }

  async subscribe(
    queue: string,
    routingKeys: string[],
    handler: EventHandler,
  ): Promise<void> {
    const subscription = { queue, routingKeys, handler };
    this.subscriptions.push(subscription);
    if (this.connection) {
      await this.startConsumer(this.connection, subscription);
    }
  }

  private async connect(): Promise<void> {
    if (this.closing) return;
    try {
      const connection = await amqp.connect(this.url);
      connection.on('error', (error: Error) =>
        this.logger.warn(`Broker connection error: ${error.message}`),
      );
      connection.on('close', () => {
        this.logger.warn('Broker connection closed');
        this.connection = null;
        this.publishChannel = null;
        this.scheduleReconnect();
      });

      const channel = await connection.createConfirmChannel();
      await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
      await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'fanout', {
        durable: true,
      });
      await channel.assertQueue(DEAD_LETTER_QUEUE, { durable: true });
      await channel.bindQueue(DEAD_LETTER_QUEUE, DEAD_LETTER_EXCHANGE, '');

      this.connection = connection;
      this.publishChannel = channel;
      for (const subscription of this.subscriptions) {
        await this.startConsumer(connection, subscription);
      }
      this.logger.log('Connected to RabbitMQ');
    } catch (error) {
      this.logger.warn(
        `RabbitMQ not reachable (${error instanceof Error ? error.message : String(error)}); retrying`,
      );
      this.connection = null;
      this.publishChannel = null;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closing || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, RECONNECT_DELAY_MS);
  }

  private async startConsumer(
    connection: amqp.ChannelModel,
    { queue, routingKeys, handler }: Subscription,
  ): Promise<void> {
    const channel = await connection.createChannel();
    await channel.assertQueue(queue, {
      durable: true,
      deadLetterExchange: DEAD_LETTER_EXCHANGE,
    });
    for (const key of routingKeys) {
      await channel.bindQueue(queue, EVENTS_EXCHANGE, key);
    }
    await channel.prefetch(20);
    await channel.consume(queue, (raw) => {
      if (!raw) return;
      void (async () => {
        try {
          await handler(JSON.parse(raw.content.toString()) as unknown);
          channel.ack(raw);
        } catch (error) {
          this.logger.error(
            `Handler for ${queue} failed, dead-lettering: ${error instanceof Error ? error.message : String(error)}`,
          );
          channel.nack(raw, false, false);
        }
      })();
    });
  }
}
