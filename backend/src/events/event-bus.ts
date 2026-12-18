export const EVENT_BUS = Symbol('EVENT_BUS');

export type EventHandler = (message: unknown) => Promise<void>;

export interface EventBus {
  publish(routingKey: string, message: unknown): Promise<void>;
  /** Durable queue bound to the given routing keys. Handler errors dead-letter the message. */
  subscribe(
    queue: string,
    routingKeys: string[],
    handler: EventHandler,
  ): Promise<void>;
  isConnected(): boolean;
}
