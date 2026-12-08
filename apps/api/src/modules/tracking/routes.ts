// Public tracking: snapshot, live updates (SSE over Redis pub/sub, polling fallback) and
// extra approval by the customer (RN-014, RN-018). Same response for invalid and expired tokens.
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { withTenant } from '@lubriflow/db';
import { CommandRejection } from '@lubriflow/domain';
import { config } from '../../config.ts';
import type { Ctx, Env } from '../../http/context.ts';
import { httpError } from '../../http/errors.ts';
import { isPublic } from '../../http/security.ts';
import { body } from '../../http/validate.ts';
import { checkRateLimit } from '../../infra/rate-limit.ts';
import { sha256 } from '../../auth/tokens.ts';
import { decideExtra } from '../operations/commands.ts';
import { buildSnapshot, locate, type TrackingSnapshot } from './snapshot.ts';

async function guard(c: Ctx) {
  const { cache, db } = c.get('deps');
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await checkRateLimit(cache, db, cache.gkey(`rl:track:${sha256(ip)}`), 120, 60)))
    httpError(429, 'TOO_MANY_REQUESTS');
  const token = c.req.param('token') ?? '';
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) httpError(404, 'NOT_FOUND');
  const loc = await locate(db, sha256(token));
  if (!loc) httpError(404, 'NOT_FOUND');
  return loc;
}

async function snapshot(c: Ctx, loc: { orderId: string; tenantId: string }): Promise<TrackingSnapshot> {
  const { cache, db, storage } = c.get('deps');
  const key = cache.tkey(loc.tenantId, `track:${loc.orderId}`);
  const cached = await cache.getJson<TrackingSnapshot>(key);
  if (cached) return cached;
  const snap = await buildSnapshot(db, storage, loc);
  if (!snap) httpError(404, 'NOT_FOUND');
  await cache.setJson(key, snap, 600);
  return snap;
}

export const trackingRoutes = new Hono<Env>()
  .get('/track/:token', isPublic(), async (c) => {
    const loc = await guard(c);
    return c.json(await snapshot(c, loc));
  })

  .get('/track/:token/events', isPublic(), async (c) => {
    const loc = await guard(c);
    const { cache } = c.get('deps');
    return streamSSE(c, async (stream) => {
      if (!cache.ready) {
        await stream.writeSSE({ event: 'poll', data: '15000' }); // client falls back to polling
        return;
      }
      // Subscriber connection: the offline queue must stay on so subscribe() waits for the connection.
      const sub = new Redis(config.redisCacheUrl, { maxRetriesPerRequest: 1, connectTimeout: 1000 });
      sub.on('error', () => {});
      const channel = cache.tkey(loc.tenantId, `os:${loc.orderId}`);
      sub.on('message', () => void stream.writeSSE({ event: 'changed', data: String(Date.now()) }));
      try {
        await sub.subscribe(channel);
        await stream.writeSSE({ event: 'ready', data: '' }); // flushes headers through proxies
      } catch {
        sub.disconnect();
        await stream.writeSSE({ event: 'poll', data: '15000' });
        return;
      }
      const heartbeat = setInterval(() => void stream.writeSSE({ event: 'ping', data: '' }), 25_000);
      await new Promise<void>((resolve) => stream.onAbort(resolve));
      clearInterval(heartbeat);
      sub.disconnect();
    });
  })

  .post('/track/:token/extras/:itemId', isPublic(), async (c) => {
    const loc = await guard(c);
    const { db, cache } = c.get('deps');
    const p = await body(c, z.object({ decision: z.enum(['approved', 'rejected']) }));
    try {
      await withTenant(db, loc.tenantId, (tx) =>
        decideExtra(tx, null, loc.orderId, c.req.param('itemId'), p.decision, 'link', new Date()),
      );
    } catch (e) {
      if (e instanceof CommandRejection) httpError(409, e.code, e.detail);
      throw e;
    }
    await cache.del(cache.tkey(loc.tenantId, `track:${loc.orderId}`));
    await cache.publish(cache.tkey(loc.tenantId, `os:${loc.orderId}`), { orderId: loc.orderId });
    return c.json(await snapshot(c, loc));
  });
