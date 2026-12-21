import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import Redis from 'ioredis';

interface MemoryBucket {
  totalHits: number;
  expiresAt: number;
}

/**
 * Distributed rate-limit storage backed by Redis when REDIS_HOST is configured,
 * with automatic fallback to local memory when Redis is unavailable.
 */
export class RedisAwareThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger(RedisAwareThrottlerStorage.name);
  private redis: Redis | null = null;
  private redisReady = false;
  private readonly memory = new Map<string, MemoryBucket>();

  constructor() {
    if (!process.env.REDIS_HOST) return;
    try {
      this.redis = new Redis({
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => (times > 2 ? null : 1000),
      });
      this.redis.on('ready', () => {
        this.redisReady = true;
        this.logger.log('Throttler storage connected to Redis');
      });
      this.redis.on('error', () => {
        this.redisReady = false;
      });
    } catch {
      this.redis = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<{
    totalHits: number;
    timeToExpire: number;
    isBlocked: boolean;
    timeToBlockExpire: number;
  }> {
    const namespacedKey = `throttle:${throttlerName}:${key}`;

    if (this.redis && this.redisReady) {
      try {
        const count = await this.redis.incr(namespacedKey);
        if (count === 1) {
          await this.redis.pexpire(namespacedKey, ttl);
        }
        const pttl = Math.max(await this.redis.pttl(namespacedKey), 0);
        const isBlocked = count > limit;
        if (isBlocked && blockDuration > 0 && count === limit + 1) {
          await this.redis.pexpire(namespacedKey, blockDuration);
        }
        return {
          totalHits: count,
          timeToExpire: Math.ceil(pttl / 1000),
          isBlocked,
          timeToBlockExpire: isBlocked ? Math.ceil((blockDuration || pttl) / 1000) : 0,
        };
      } catch {
        this.redisReady = false;
      }
    }

    const now = Date.now();
    const existing = this.memory.get(namespacedKey);
    let bucket: MemoryBucket;
    if (!existing || existing.expiresAt <= now) {
      bucket = { totalHits: 1, expiresAt: now + ttl };
    } else {
      bucket = { totalHits: existing.totalHits + 1, expiresAt: existing.expiresAt };
    }

    const isBlocked = bucket.totalHits > limit;
    if (isBlocked && blockDuration > 0 && bucket.totalHits === limit + 1) {
      bucket.expiresAt = now + blockDuration;
    }
    this.memory.set(namespacedKey, bucket);

    // Occasional cleanup to prevent unbounded memory growth
    if (this.memory.size > 5000) {
      for (const [k, v] of this.memory.entries()) {
        if (v.expiresAt <= now) this.memory.delete(k);
      }
    }

    const remainingSec = Math.max(Math.ceil((bucket.expiresAt - now) / 1000), 0);
    return {
      totalHits: bucket.totalHits,
      timeToExpire: remainingSec,
      isBlocked,
      timeToBlockExpire: isBlocked ? remainingSec : 0,
    };
  }
}
