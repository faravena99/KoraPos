/**
 * Pure Hexagonal Event Bus Port (Zero framework dependencies).
 * Swap Redis Streams, RabbitMQ, Kafka, or GCP Pub/Sub without touching domain/application code.
 */
export const EVENT_TOPICS = {
  SALE_COMPLETED: 'pos.sale.completed',
  SALE_VOIDED: 'pos.sale.voided',
  STOCK_CHANGED: 'inventory.stock.changed',
  CASH_SESSION_CLOSED: 'cash.session.closed',
} as const;

export type EventTopic = (typeof EVENT_TOPICS)[keyof typeof EVENT_TOPICS];

export interface DomainEventEnvelope {
  eventId: string;
  topic: EventTopic | string;
  eventType: string;
  aggregateId?: string | null;
  payload: Record<string, unknown>;
  occurredAt: string;
}

export interface EventConsumer {
  name: string;
  topic: EventTopic | string;
  handle(event: DomainEventEnvelope): Promise<void>;
}

export const EVENT_BUS_PORT = Symbol('EVENT_BUS_PORT');

export interface EventBusPort {
  publish(event: DomainEventEnvelope): Promise<void>;
  subscribe(consumer: EventConsumer): void;
  getBrokerStatus(): { transport: string; connected: boolean };
}
