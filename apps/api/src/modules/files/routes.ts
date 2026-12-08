// Presigned URLs for photos, signatures, logos and PDFs. Keys are scoped to the tenant.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../../http/context.ts';
import { httpError } from '../../http/errors.ts';
import { requireCap } from '../../http/security.ts';
import { body } from '../../http/validate.ts';

const KEY = /^t\/[0-9a-f-]{36}\/[a-z0-9/_.-]{1,200}$/;

export const fileRoutes = new Hono<Env>()
  .post('/presign', requireCap('authenticated'), async (c) => {
    const { storage } = c.get('deps');
    const a = c.get('auth');
    const p = await body(
      c,
      z.object({
        key: z.string().regex(KEY),
        contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
      }),
    );
    if (!p.key.startsWith(`t/${a.tid}/`)) httpError(403, 'FORBIDDEN_SCOPE');
    return c.json({ url: await storage.putUrl(p.key, p.contentType) });
  })
  .get('/url', requireCap('authenticated'), async (c) => {
    const { storage } = c.get('deps');
    const a = c.get('auth');
    const key = c.req.query('key') ?? '';
    if (!KEY.test(key) || !key.startsWith(`t/${a.tid}/`)) httpError(403, 'FORBIDDEN_SCOPE');
    return c.json({ url: await storage.getUrl(key) });
  });
