// Topic -> processor. Each processor receives the job data (always with tenantId).
import type { Job } from 'bullmq';
import type { Deps } from '@lubriflow/api/deps-type';

export type Processor = (job: Job, deps: Deps) => Promise<unknown>;

export const processors: Record<string, Processor> = {
  test: async (job) => ({ echoed: job.data }),
};

/** Repeatable jobs (cron). Added by phases that need them. */
export const schedules: { topic: string; jobId: string; every: number; data?: Record<string, unknown> }[] = [];
