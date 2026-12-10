import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { cors } from 'hono/cors';
import { config } from './config.ts';
import type { Deps, Env } from './http/context.ts';
import { isPublic } from './http/security.ts';
import { authRoutes } from './auth/routes.ts';
import { syncRoutes } from './sync/routes.ts';
import { adminRoutes } from './modules/admin/routes.ts';
import { catalogRoutes } from './modules/catalog/routes.ts';
import { lookupRoutes } from './modules/lookup/routes.ts';
import { fileRoutes } from './modules/files/routes.ts';
import { trackingRoutes } from './modules/tracking/routes.ts';
import { posRoutes } from './modules/pos/routes.ts';
import './modules/index.ts';

export function createApp(deps: Deps) {
  const app = new Hono<Env>();
  app.use('*', cors({ origin: config.publicWebUrl, credentials: true }));
  app.use('*', async (c, next) => {
    c.set('deps', deps);
    await next();
  });

  app.get('/api/health', isPublic(), async (c) => {
    let db = false;
    try {
      await deps.db.execute('select 1' as never);
      db = true;
    } catch {
      /* reported below */
    }
    const status = { ok: db, db, redisCache: deps.cache.ready, redisQueue: deps.queues.ready };
    if (!db) return c.json(status, 503);
    return c.json(status, 200);
  });

  app.route('/api/auth', authRoutes);
  app.route('/api/sync', syncRoutes);
  app.route('/api/admin', adminRoutes);
  app.route('/api/catalog', catalogRoutes);
  app.route('/api/pos', posRoutes);
  app.route('/api/lookup', lookupRoutes);
  app.route('/api/files', fileRoutes);
  app.route('/api/public', trackingRoutes);

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      const code = (err.cause as { code?: string })?.code ?? 'ERROR';
      return c.json({ error: code, message: err.message }, err.status);
    }
    console.error(err);
    return c.json({ error: 'INTERNAL_ERROR' }, 500);
  });
  return app;
}
