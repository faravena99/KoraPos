import { Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../../../shared/infrastructure/database/database.service';
import {
  DomainEventEnvelope,
  EVENT_BUS_PORT,
  EVENT_TOPICS,
  EventBusPort,
  EventTopic,
} from '../domain/event-bus.port';
import { RedisEventBusAdapter } from '../infrastructure/redis-event-bus.adapter';

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private readonly maxRelayAttempts = 5;
  private timer: NodeJS.Timeout | null = null;
  private isPolling = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(EVENT_BUS_PORT) private readonly eventBus: EventBusPort,
    private readonly busAdapter: RedisEventBusAdapter,
  ) {}

  onModuleInit(): void {
    // Register built-in idempotent consumers (demonstrating decoupled EDA architecture)
    this.eventBus.subscribe({
      name: 'billing-dte-consumer',
      topic: EVENT_TOPICS.SALE_COMPLETED,
      handle: async (event) => {
        if (event.payload?.simulateBillingFailure) {
          throw new Error('Simulated SII / Billing provider timeout (DLQ verification)');
        }
        this.logger.debug(`[billing-dte-consumer] Processed sale ${event.payload?.receiptNumber}`);
      },
    });

    this.eventBus.subscribe({
      name: 'stock-alert-consumer',
      topic: EVENT_TOPICS.STOCK_CHANGED,
      handle: async (event) => {
        this.logger.debug(`[stock-alert-consumer] Synced stock event ${event.eventId}`);
      },
    });

    // Poll Transactional Outbox every 2 seconds (skip-locked, At-Least-Once across pods)
    this.timer = setInterval(() => {
      this.flushPendingOutbox().catch((err) =>
        this.logger.warn(`Outbox relay poll warning: ${(err as Error).message}`),
      );
    }, 2000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Enqueues a domain event inside the caller's PostgreSQL ACID transaction (Transactional Outbox Pattern).
   */
  async enqueueInTransaction(
    client: PoolClient,
    params: {
      topic: EventTopic;
      eventType: string;
      aggregateId?: string | null;
      payload: Record<string, unknown>;
    },
  ): Promise<string> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO outbox_events (topic, event_type, aggregate_id, payload, status)
       VALUES ($1, $2, $3, $4::jsonb, 'PENDING')
       RETURNING id`,
      [params.topic, params.eventType, params.aggregateId ?? null, JSON.stringify(params.payload)],
    );
    setTimeout(() => {
      this.flushPendingOutbox().catch(() => {});
    }, 50);
    return res.rows[0].id;
  }

  /**
   * Genuine At-Least-Once Relay:
   * 1. Reclaims stale PROCESSING rows (> 60s old, e.g. crashed pod) back to PENDING.
   * 2. Atomically claims PENDING rows into PROCESSING with FOR UPDATE SKIP LOCKED.
   * 3. Publishes each event and marks PUBLISHED *only after* broker publish succeeds.
   * 4. Retries with exponential backoff up to maxRelayAttempts before marking FAILED + DLQ.
   */
  async flushPendingOutbox(): Promise<number> {
    if (this.isPolling) return 0;
    this.isPolling = true;
    let processed = 0;

    try {
      const batch = await this.db.withTransaction(async (client) => {
        // Recover orphaned PROCESSING events if a previous pod crashed mid-publish
        await client.query(
          `UPDATE outbox_events
           SET status = 'PENDING', locked_at = NULL
           WHERE status = 'PROCESSING' AND locked_at < NOW() - interval '60 seconds'`,
        );

        const res = await client.query<{
          id: string;
          topic: string;
          event_type: string;
          aggregate_id: string | null;
          payload: Record<string, unknown>;
          attempts: number;
          created_at: Date;
        }>(
          `SELECT id, topic, event_type, aggregate_id, payload, attempts, created_at
           FROM outbox_events
           WHERE status = 'PENDING' AND next_retry_at <= NOW()
           ORDER BY created_at ASC
           LIMIT 25
           FOR UPDATE SKIP LOCKED`,
        );

        for (const row of res.rows) {
          await client.query(
            `UPDATE outbox_events
             SET status = 'PROCESSING', locked_at = NOW(), attempts = attempts + 1
             WHERE id = $1`,
            [row.id],
          );
        }
        return res.rows;
      });

      for (const row of batch) {
        const envelope: DomainEventEnvelope = {
          eventId: row.id,
          topic: row.topic,
          eventType: row.event_type,
          aggregateId: row.aggregate_id,
          payload: row.payload,
          occurredAt: new Date(row.created_at).toISOString(),
        };

        try {
          await this.eventBus.publish(envelope);
          await this.db.query(
            `UPDATE outbox_events
             SET status = 'PUBLISHED', published_at = NOW(), locked_at = NULL, last_error = NULL
             WHERE id = $1`,
            [row.id],
          );
          processed++;
        } catch (err) {
          const msg = (err as Error).message || 'Outbox publish error';
          const nextAttempt = row.attempts + 1;
          if (nextAttempt >= this.maxRelayAttempts) {
            await this.db.query(
              `UPDATE outbox_events
               SET status = 'FAILED', locked_at = NULL, last_error = $2
               WHERE id = $1`,
              [row.id, msg],
            );
            await this.db.query(
              `INSERT INTO dead_letter_events (original_event_id, topic, consumer_name, payload, error_message, attempts, status)
               VALUES ($1, $2, 'outbox-relay', $3::jsonb, $4, $5, 'OPEN')`,
              [row.id, row.topic, JSON.stringify(envelope), msg, nextAttempt],
            );
          } else {
            const backoffSeconds = Math.min(300, Math.pow(2, nextAttempt) * 5);
            await this.db.query(
              `UPDATE outbox_events
               SET status = 'PENDING', locked_at = NULL, last_error = $2,
                   next_retry_at = NOW() + ($3 || ' seconds')::interval
               WHERE id = $1`,
              [row.id, msg, backoffSeconds],
            );
          }
        }
      }
    } finally {
      this.isPolling = false;
    }
    return processed;
  }

  async getStats() {
    const [outboxRes, dlqRes, procRes] = await Promise.all([
      this.db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM outbox_events GROUP BY status`,
      ),
      this.db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM dead_letter_events GROUP BY status`,
      ),
      this.db.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM processed_events`),
    ]);

    const outboxMap = Object.fromEntries(outboxRes.rows.map((r) => [r.status, Number(r.count)]));
    const dlqMap = Object.fromEntries(dlqRes.rows.map((r) => [r.status, Number(r.count)]));

    return {
      broker: this.eventBus.getBrokerStatus(),
      outbox: {
        pending: (outboxMap['PENDING'] ?? 0) + (outboxMap['PROCESSING'] ?? 0),
        published: outboxMap['PUBLISHED'] ?? 0,
        failed: outboxMap['FAILED'] ?? 0,
      },
      dlq: {
        open: dlqMap['OPEN'] ?? 0,
        reprocessed: dlqMap['REPROCESSED'] ?? 0,
      },
      idempotentProcessedTotal: Number(procRes.rows[0]?.count ?? 0),
    };
  }

  async listDlq(limit = 50) {
    const res = await this.db.query(
      `SELECT id, original_event_id AS "originalEventId", topic, consumer_name AS "consumerName",
              payload, error_message AS "errorMessage", attempts, status,
              reprocessed_at AS "reprocessedAt", created_at AS "createdAt"
       FROM dead_letter_events
       ORDER BY (status = 'OPEN') DESC, created_at DESC
       LIMIT $1`,
      [Math.min(Math.max(limit, 1), 100)],
    );
    return res.rows;
  }

  async reprocessDlqEvent(dlqId: string) {
    const res = await this.db.query<{
      id: string;
      original_event_id: string;
      topic: string;
      consumer_name: string;
      payload: DomainEventEnvelope;
    }>(`SELECT id, original_event_id, topic, consumer_name, payload FROM dead_letter_events WHERE id = $1`, [
      dlqId,
    ]);
    const row = res.rows[0];
    if (!row) throw new NotFoundException('Evento DLQ no encontrado');

    const cleanEnvelope: DomainEventEnvelope = {
      ...row.payload,
      payload: { ...(row.payload?.payload ?? {}), simulateBillingFailure: false },
    };

    try {
      // Deliver ONLY to the specific consumer that failed (unless outbox-relay itself failed)
      if (row.consumer_name === 'outbox-relay') {
        await this.busAdapter.publish(cleanEnvelope);
      } else {
        await this.busAdapter.deliverToConsumer(row.consumer_name, cleanEnvelope);
      }

      await this.db.query(
        `UPDATE dead_letter_events SET status = 'REPROCESSED', reprocessed_at = NOW(), attempts = attempts + 1 WHERE id = $1`,
        [dlqId],
      );

      return { ok: true, id: dlqId, status: 'REPROCESSED' };
    } catch (err) {
      await this.db.query(
        `UPDATE dead_letter_events SET attempts = attempts + 1, error_message = $2 WHERE id = $1`,
        [dlqId, (err as Error).message || 'Reprocess failed'],
      );
      throw err;
    }
  }
}
