import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { createDeps } from '@lubriflow/api/deps';
import { config } from '@lubriflow/api/config';
import { processors, schedules } from './processors/index.ts';

const { deps, close } = createDeps();
const connection = new Redis(config.redisQueueUrl, { maxRetriesPerRequest: null });

const workers = Object.entries(processors).map(
  ([topic, fn]) =>
    new Worker(topic, (job) => fn(job, deps), { connection, concurrency: topic === 'sunat-send' ? 4 : 2 }),
);
for (const w of workers) {
  w.on('failed', (job, err) => console.error(`[${w.name}] job ${job?.id} failed:`, err.message));
}
for (const s of schedules) {
  await deps.queues
    .queue(s.topic)
    .upsertJobScheduler(s.jobId, { every: s.every }, { name: s.topic, data: s.data ?? {} });
}
console.log(`worker running: ${Object.keys(processors).join(', ')}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await Promise.all(workers.map((w) => w.close()));
    connection.disconnect();
    await close();
    process.exit(0);
  });
}
