import { Injectable } from '@nestjs/common';
import type { EventBus, EventHandler } from './event-bus';

/** Used by tests and when RABBITMQ_URL is not configured. Same routing rules as the real broker. */
@Injectable()
export class InMemoryEventBus implements EventBus {
  private readonly subscriptions: {
    keys: string[];
    handler: EventHandler;
  }[] = [];

  async publish(routingKey: string, message: unknown): Promise<void> {
    // Round-trip through JSON so tests see the same data a real broker delivers.
    const wire: unknown = JSON.parse(JSON.stringify(message));
    for (const subscription of this.subscriptions) {
      if (subscription.keys.includes(routingKey)) {
        await subscription.handler(wire);
      }
    }
  }

  subscribe(
    _queue: string,
    routingKeys: string[],
    handler: EventHandler,
  ): Promise<void> {
    this.subscriptions.push({ keys: routingKeys, handler });
    return Promise.resolve();
  }

  isConnected(): boolean {
    return true;
  }
}
