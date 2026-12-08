import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../http/context.ts';
import { httpError } from '../http/errors.ts';
import { requireCap } from '../http/security.ts';
import { body } from '../http/validate.ts';
import { processCommand, TransientDbError } from './ingest.ts';

const Batch = z.object({ commands: z.array(z.unknown()).min(1).max(200) });

export const syncRoutes = new Hono<Env>().post('/commands', requireCap('authenticated'), async (c) => {
  const deps = c.get('deps');
  const auth = c.get('auth');
  const { commands } = await body(c, Batch);
  const release = auth.did ? await deps.cache.lock(deps.cache.tkey(auth.tid, `lock:dev:${auth.did}`), 30_000) : null;
  try {
    const results = [];
    for (const raw of commands) results.push(await processCommand(deps, auth, raw));
    return c.json({ results });
  } catch (err) {
    if (err instanceof TransientDbError) httpError(503, 'DB_UNAVAILABLE');
    throw err;
  } finally {
    await release?.();
  }
});
