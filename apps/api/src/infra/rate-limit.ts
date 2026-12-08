// Rate limiting with Redis first and a Postgres fixed-window fallback (redis-strategy).
import { sql } from 'drizzle-orm';
import type { Db } from '@lubriflow/db';
import type { Cache } from './cache.ts';

export async function checkRateLimit(
  cache: Cache,
  db: Db,
  key: string,
  max: number,
  windowSec: number,
): Promise<boolean> {
  const r = await cache.rateLimit(key, max, windowSec);
  if (r) return r.allowed;
  const windowStart = new Date(Math.floor(Date.now() / (windowSec * 1000)) * windowSec * 1000);
  const rows = await db.execute<{ count: number }>(sql`
    insert into rate_limit_counter (key, window_start, count) values (${key}, ${windowStart.toISOString()}, 1)
    on conflict (key, window_start) do update set count = rate_limit_counter.count + 1
    returning count`);
  return Number(rows.rows[0]?.count ?? 0) <= max;
}

export async function resetRateLimit(cache: Cache, db: Db, key: string) {
  await cache.resetRateLimit(key);
  await db.execute(sql`delete from rate_limit_counter where key = ${key}`);
}
