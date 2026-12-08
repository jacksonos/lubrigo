import { createDb } from '@lubriflow/db';
import { config } from './config.ts';
import type { Deps } from './http/context.ts';
import { Cache } from './infra/cache.ts';
import { Queues } from './infra/queue.ts';
import { Storage } from './infra/storage.ts';
import { MockBillingProvider } from './modules/billing/provider.ts';

export function createDeps(overrides: Partial<{ databaseUrl: string }> = {}) {
  const { db, pool } = createDb(overrides.databaseUrl ?? config.databaseUrl);
  const deps: Deps = {
    db,
    cache: new Cache({ url: config.redisCacheUrl, env: config.env, version: config.cacheVersion }),
    queues: new Queues(config.redisQueueUrl),
    storage: new Storage(config.s3),
    billing: new MockBillingProvider(),
  };
  const close = async () => {
    await deps.cache.close();
    await deps.queues.close();
    await pool.end();
  };
  return { deps, pool, close };
}
