import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { Subject } from 'rxjs';
import { DatabaseService } from '../../../shared/infrastructure/database/database.service';
import { DomainEventEnvelope, EventBusPort, EventConsumer } from '../domain/event-bus.port';

@Injectable()
export class RedisEventBusAdapter implements EventBusPort, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisEventBusAdapter.name);
  private readonly consumers: EventConsumer[] = [];
  private redis: Redis | null = null;
  private redisConnected = false;

  /** Live stream for SSE multi-screen synchronization */
  readonly realtimeStream$ = new Subject<DomainEventEnvelope>();

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    if (!process.env.REDIS_HOST) {
      this.logger.log('REDIS_HOST not set; running EventBus in Postgres-backed in-process Pub/Sub mode');
      return;
    }
    try {
      this.redis = new Redis({
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => (times > 2 ? null : 1000),
      });
      this.redis.on('ready', () => {
        this.redisConnected = true;
        this.logger.log('Connected to Redis Streams Pub/Sub broker');
      });
      this.redis.on('error', (err) => {
        this.redisConnected = false;
        this.logger.warn(`Redis Pub/Sub unavailable (${err.message}); falling back to Postgres outbox dispatch`);
      });
    } catch {
      this.redis = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
    this.realtimeStream$.complete();
  }

  subscribe(consumer: EventConsumer): void {
    this.consumers.push(consumer);
  }

  getBrokerStatus(): { transport: string; connected: boolean } {
    return {
      transport: this.redisConnected ? 'Redis Streams + Postgres Outbox' : 'Postgres Outbox + Local Pub/Sub',
      connected: true,
    };
  }

  async publish(event: DomainEventEnvelope): Promise<void> {
    // 1. Append to Redis Stream topic (`stream:<topic>`) when Redis is connected
    if (this.redis && this.redisConnected) {
      try {
        await this.redis.xadd(
          `stream:${event.topic}`,
          'MAXLEN',
          '~',
          '10000',
          '*',
          'eventId',
          event.eventId,
          'eventType',
          event.eventType,
          'payload',
          JSON.stringify(event.payload),
        );
      } catch (err) {
        this.logger.warn(`Redis XADD warning: ${(err as Error).message}`);
      }
    }

    // 2. Broadcast to live SSE subscribers (multi-screen sync)
    this.realtimeStream$.next(event);

    // 3. Deliver to all matching idempotent consumers with DLQ protection
    const matching = this.consumers.filter((c) => c.topic === event.topic || c.topic === '*');
    for (const consumer of matching) {
      await this.deliverIdempotently(consumer, event, { recordDlqOnError: true });
    }
  }

  /**
   * Targeted single-consumer delivery for DLQ replay so other consumers & SSE are not re-triggered.
   * Throws on failure so the DLQ status is only marked REPROCESSED on genuine success.
   */
  async deliverToConsumer(consumerName: string, event: DomainEventEnvelope): Promise<void> {
    const consumer = this.consumers.find((c) => c.name === consumerName);
    if (!consumer) {
      throw new NotFoundException(`Consumidor no registrado: ${consumerName}`);
    }
    await this.deliverIdempotently(consumer, event, { recordDlqOnError: false });
  }

  /**
   * Effectively-once consumer delivery:
   * - Checks/records `(consumer_name, event_id)` in `processed_events`.
   * - On failure, optionally captures full payload & error in `dead_letter_events` (DLQ).
   */
  async deliverIdempotently(
    consumer: EventConsumer,
    event: DomainEventEnvelope,
    options: { recordDlqOnError: boolean } = { recordDlqOnError: true },
  ): Promise<void> {
    try {
      const already = await this.db.query(
        `SELECT 1 FROM processed_events WHERE consumer_name = $1 AND event_id = $2`,
        [consumer.name, event.eventId],
      );
      if (already.rowCount && already.rowCount > 0) {
        return; // Idempotent skip
      }

      await consumer.handle(event);

      await this.db.query(
        `INSERT INTO processed_events (consumer_name, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [consumer.name, event.eventId],
      );
    } catch (err) {
      const msg = (err as Error).message || 'Unknown consumer error';
      this.logger.error(`Consumer [${consumer.name}] failed for event ${event.eventId}: ${msg}`);
      if (!options.recordDlqOnError) {
        throw err;
      }
      await this.db.query(
        `INSERT INTO dead_letter_events (original_event_id, topic, consumer_name, payload, error_message, status)
         VALUES ($1, $2, $3, $4::jsonb, $5, 'OPEN')`,
        [event.eventId, event.topic, consumer.name, JSON.stringify(event), msg],
      );
    }
  }
}
