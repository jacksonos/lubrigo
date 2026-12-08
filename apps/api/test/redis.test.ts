import { afterAll, describe, expect, it } from 'vitest';
import { Cache } from '../src/infra/cache.ts';
import { checkRateLimit } from '../src/infra/rate-limit.ts';
import { setupApp } from './helpers.ts';

const { deps, close } = setupApp();
const live = new Cache({ url: 'redis://127.0.0.1:63790', env: 'test', version: 1 });
const dead = new Cache({ url: 'redis://127.0.0.1:1', env: 'test', version: 1 });
afterAll(async () => {
  await live.close();
  await dead.close();
  await close();
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('redis strategy (AC-F0-05)', () => {
  it('namespaces keys by tenant so one tenant cannot read another tenant key', async () => {
    await wait(200);
    await live.setJson(live.tkey('tenant-a', 'config'), { x: 1 }, 60);
    expect(await live.getJson(live.tkey('tenant-a', 'config'))).toEqual({ x: 1 });
    expect(await live.getJson(live.tkey('tenant-b', 'config'))).toBeNull();
    expect(live.tkey('t1', 'catalog', 'b1')).toBe('test:v1:t:t1:b:b1:catalog');
  });

  it('cache-aside reads through when Redis is down', async () => {
    let loads = 0;
    const v = await dead.remember(dead.tkey('t', 'k'), 60, async () => ++loads);
    expect(v).toBe(1);
    expect(await dead.remember(dead.tkey('t', 'k'), 60, async () => ++loads)).toBe(2);
  });

  it('rate limiting falls back to Postgres when Redis is down', async () => {
    const key = `rl:test:${Date.now()}`;
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++) results.push(await checkRateLimit(dead, deps.db, key, 3, 60));
    expect(results).toEqual([true, true, true, false]);
  });

  it('locks are exclusive and released by their owner only', async () => {
    const key = live.gkey(`lock:test:${Date.now()}`);
    const release = await live.lock(key, 5000);
    expect(release).not.toBeNull();
    expect(await live.lock(key, 5000)).toBeNull();
    await release!();
    expect(await live.lock(key, 5000)).not.toBeNull();
  });
});
