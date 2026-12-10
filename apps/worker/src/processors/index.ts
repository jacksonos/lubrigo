// Topic -> processor. Each processor receives the job data (always with tenantId).
import type { Job } from 'bullmq';
import { sql } from 'drizzle-orm';
import type { Deps } from '@lubriflow/api/deps-type';
import { monitorDeadlines, sendDocument } from '@lubriflow/api/sunat';

export type Processor = (job: Job, deps: Deps) => Promise<unknown>;

export const processors: Record<string, Processor> = {
  test: async (job) => ({ echoed: job.data }),
  'sunat-send': async (job, deps) => sendDocument(deps, job.data as { tenantId: string; documentId: string }),
  'sunat-deadline-monitor': async (_job, deps) => monitorDeadlines(deps),
  // Closed orders older than 30 days leave the devices (supuesto OQ-007).
  maintenance: async (job, deps) => {
    if (job.data.task === 'orders-sync-window') {
      const r = await deps.db.execute<{ n: number }>(sql`select orders_close_sync_window(30) as n`);
      return { closed: r.rows[0]?.n ?? 0 };
    }
    return null;
  },
};

/** Repeatable jobs (cron). Added by phases that need them. */
export const schedules: { topic: string; jobId: string; every: number; data?: Record<string, unknown> }[] = [
  { topic: 'maintenance', jobId: 'orders-sync-window', every: 6 * 3600_000, data: { task: 'orders-sync-window' } },
  { topic: 'sunat-deadline-monitor', jobId: 'sunat-deadline-monitor', every: 15 * 60_000 },
];
