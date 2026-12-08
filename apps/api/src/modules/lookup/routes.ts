import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../../http/context.ts';
import { httpError } from '../../http/errors.ts';
import { requireCap } from '../../http/security.ts';
import { checkRateLimit } from '../../infra/rate-limit.ts';
import { sha256 } from '../../auth/tokens.ts';
import { MockDocLookup, type DocLookupProvider, type DocLookupResult } from './provider.ts';

export let docLookup: DocLookupProvider = new MockDocLookup();
export function setDocLookup(p: DocLookupProvider) {
  docLookup = p;
}

const Q = z.object({ type: z.enum(['DNI', 'RUC']), number: z.string().regex(/^\d{8}(\d{3})?$/) });

export const lookupRoutes = new Hono<Env>().get('/doc', requireCap('customers.write'), async (c) => {
  const { cache, db } = c.get('deps');
  const a = c.get('auth');
  const q = Q.safeParse({ type: c.req.query('type'), number: c.req.query('number') });
  if (!q.success) httpError(422, 'VALIDATION_FAILED');
  // Third-party lookups are cached for days (redis-strategy) and capped per tenant.
  const key = cache.gkey(`ext:docid:${sha256(`${q.data.type}:${q.data.number}`)}`);
  const hit = await cache.getJson<DocLookupResult | { none: true }>(key);
  if (hit) return c.json('none' in hit ? null : hit);
  if (!(await checkRateLimit(cache, db, cache.tkey(a.tid, 'rl:docid'), 500, 86400))) httpError(429, 'QUOTA_EXCEEDED');
  const result = await docLookup.lookup(q.data.type, q.data.number);
  await cache.setJson(key, result ?? { none: true }, result ? 7 * 86400 : 3600);
  return c.json(result);
});
