// BullMQ queues on redis-queue (noeviction + AOF). Topics are the outbox topics.
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export const TOPICS = [
  'sunat-send',
  'sunat-deadline-monitor',
  'notifications',
  'stock-reconcile',
  'reports-aggregate',
  'files-cleanup',
  'test',
] as const;
export type Topic = (typeof TOPICS)[number];

export class Queues {
  readonly connection: Redis;
  private readonly queues = new Map<string, Queue>();

  constructor(url: string) {
    this.connection = new Redis(url, { maxRetriesPerRequest: null, enableOfflineQueue: false, connectTimeout: 500 });
    this.connection.on('error', () => {});
  }

  get ready() {
    return this.connection.status === 'ready';
  }

  queue(topic: string): Queue {
    let q = this.queues.get(topic);
    if (!q) {
      q = new Queue(topic, { connection: this.connection });
      q.on('error', () => {});
      this.queues.set(topic, q);
    }
    return q;
  }

  async add(topic: string, jobId: string, data: unknown) {
    await this.queue(topic).add(topic, data, {
      jobId,
      attempts: 8,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
  }

  /** Like add(), but first drops a finished (failed/completed) job with the same id, which BullMQ would otherwise ignore. */
  async requeue(topic: string, jobId: string, data: unknown) {
    const job = await this.queue(topic).getJob(jobId);
    if (job) {
      const state = await job.getState();
      if (state === 'failed' || state === 'completed') await job.remove();
    }
    await this.add(topic, jobId, data);
  }

  async close() {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => {})));
    this.connection.disconnect();
  }
}
