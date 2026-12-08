import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { createDeps } from './deps.ts';
import { startOutboxDispatcher } from './infra/outbox.ts';

const { deps, close } = createDeps();
await deps.storage.ensureBucket().catch((err) => console.warn('storage not ready:', err.message));
const app = createApp(deps);
const stopOutbox = config.outboxDispatcher ? startOutboxDispatcher(deps.db, deps.queues) : () => {};
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' });
console.log(`api listening on :${config.port}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    stopOutbox();
    server.close();
    await close();
    process.exit(0);
  });
}
