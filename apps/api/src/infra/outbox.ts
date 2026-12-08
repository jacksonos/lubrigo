// Publishes committed outbox rows to BullMQ (ADR-004). If redis-queue is down rows stay
// pending and are retried; jobId = entity id keeps the publish idempotent.
import { sql } from 'drizzle-orm';
import type { Db } from '@lubriflow/db';
import type { Queues } from './queue.ts';

type Row = { id: string; tenant_id: string; topic: string; job_id: string; payload: unknown };

export async function dispatchOutbox(db: Db, queues: Queues, limit = 100): Promise<number> {
  if (!queues.ready) return 0;
  const { rows } = await db.execute<Row>(sql`select * from outbox_pending(${limit})`);
  if (rows.length === 0) return 0;
  const done: string[] = [];
  for (const r of rows) {
    try {
      await queues.add(r.topic, r.job_id, { tenantId: r.tenant_id, ...(r.payload as object) });
      done.push(r.id);
    } catch {
      break; // queue went away: retry the rest next tick, in order
    }
  }
  if (done.length) await db.execute(sql`select outbox_mark_dispatched(${`{${done.join(',')}}`}::uuid[])`);
  return done.length;
}

export function startOutboxDispatcher(db: Db, queues: Queues, intervalMs = 1000): () => void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      while ((await dispatchOutbox(db, queues)) > 0) {
        /* drain */
      }
    } catch (err) {
      console.error('outbox dispatch failed', err);
    } finally {
      running = false;
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
