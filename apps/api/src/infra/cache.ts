// Redis helpers (docs/architecture/redis-strategy.md). Redis is never the source of truth:
// every operation degrades gracefully when Redis is down.
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';

export type CacheOptions = { url: string; env: string; version: number };

export class Cache {
  readonly redis: Redis;
  private readonly prefix: string;

  constructor(opts: CacheOptions) {
    this.redis = new Redis(opts.url, {
      lazyConnect: false,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 500,
      commandTimeout: 300,
      retryStrategy: (n) => Math.min(n * 200, 2000),
    });
    this.redis.on('error', () => {}); // reported via health checks, never crash
    this.prefix = `${opts.env}:v${opts.version}`;
  }

  /** Tenant-scoped key: {env}:v{n}:t:{tenantId}[:b:{branchId}]:{resource}. */
  tkey(tenantId: string, resource: string, branchId?: string): string {
    return `${this.prefix}:t:${tenantId}${branchId ? `:b:${branchId}` : ''}:${resource}`;
  }

  gkey(resource: string): string {
    return `${this.prefix}:${resource}`;
  }

  get ready(): boolean {
    return this.redis.status === 'ready';
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (!this.ready) return null;
    try {
      const v = await this.redis.get(key);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSec: number): Promise<void> {
    if (!this.ready) return;
    try {
      await this.redis.set(key, JSON.stringify(value), 'EX', ttlSec);
    } catch {
      /* cache is best effort */
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!this.ready || keys.length === 0) return;
    try {
      await this.redis.del(...keys);
    } catch {
      /* best effort; TTL is the backstop */
    }
  }

  /** Cache-aside: reads through to `load` on miss or when Redis is down. */
  async remember<T>(key: string, ttlSec: number, load: () => Promise<T>): Promise<T> {
    const hit = await this.getJson<T>(key);
    if (hit !== null) return hit;
    const value = await load();
    await this.setJson(key, value, ttlSec);
    return value;
  }

  /**
   * Sliding-window rate limit. Returns null when Redis is unavailable so the caller can
   * fall back to the Postgres counter.
   */
  async rateLimit(key: string, max: number, windowSec: number): Promise<{ allowed: boolean; count: number } | null> {
    if (!this.ready) return null;
    try {
      const now = Date.now();
      const res = await this.redis
        .multi()
        .zremrangebyscore(key, 0, now - windowSec * 1000)
        .zadd(key, now, `${now}-${randomUUID()}`)
        .zcard(key)
        .pexpire(key, windowSec * 1000)
        .exec();
      const count = Number(res?.[2]?.[1] ?? 0);
      return { allowed: count <= max, count };
    } catch {
      return null;
    }
  }

  async resetRateLimit(key: string) {
    await this.del(key);
  }

  /** Lock with owner token; returns a release function or null if not acquired / Redis down. */
  async lock(key: string, ttlMs: number): Promise<(() => Promise<void>) | null> {
    if (!this.ready) return null;
    const token = randomUUID();
    try {
      const ok = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
      if (ok !== 'OK') return null;
    } catch {
      return null;
    }
    return async () => {
      try {
        await this.redis.eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          1,
          key,
          token,
        );
      } catch {
        /* expires by TTL */
      }
    };
  }

  async publish(channel: string, message: unknown): Promise<void> {
    if (!this.ready) return;
    try {
      await this.redis.publish(channel, JSON.stringify(message));
    } catch {
      /* subscribers fall back to polling */
    }
  }

  async close() {
    this.redis.disconnect();
  }
}
