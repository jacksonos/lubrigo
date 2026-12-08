import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { schema, withTenant } from '@lubriflow/db';
import { config } from '../config.ts';
import type { Env } from '../http/context.ts';
import { httpError } from '../http/errors.ts';
import { isPublic, requireCap } from '../http/security.ts';
import { body } from '../http/validate.ts';
import { checkRateLimit, resetRateLimit } from '../infra/rate-limit.ts';
import { verifySecret } from './passwords.ts';
import { jwks } from './keys.ts';
import { sha256, signPowerSync } from './tokens.ts';
import { ensureDevice, findRefresh, issueSession, revokeFamily } from './session.ts';

const COOKIE = 'lf_refresh';

const LoginBody = z.object({
  email: z.email(),
  password: z.string().min(1),
  deviceId: z.uuid(),
  deviceName: z.string().min(1).max(80).default('Dispositivo'),
});

type UserRow = { id: string; tenant_id: string; password_hash: string; active: boolean; tenant_status: string };

export const authRoutes = new Hono<Env>()
  .get('/jwks', isPublic(), (c) => c.json(jwks))

  .post('/login', isPublic(), async (c) => {
    const { db, cache } = c.get('deps');
    const input = await body(c, LoginBody);
    const email = input.email.toLowerCase();
    const rlKey = cache.gkey(`rl:login:${sha256(email)}`);
    if (!(await checkRateLimit(cache, db, rlKey, config.loginLimit.max, config.loginLimit.windowSec))) {
      httpError(429, 'TOO_MANY_ATTEMPTS');
    }
    const { rows } = await db.execute<UserRow>(sql`select * from auth_find_user(${email})`);
    const u = rows[0];
    // Same error for unknown user and wrong password.
    if (!u || !(await verifySecret(u.password_hash, input.password))) httpError(401, 'INVALID_CREDENTIALS');
    if (!u.active || u.tenant_status !== 'active') httpError(403, 'ACCOUNT_DISABLED');

    const firstBranch = await withTenant(db, u.tenant_id, async (tx) => {
      const [r] = await tx
        .select({ branchId: schema.userBranchRole.branchId })
        .from(schema.userBranchRole)
        .where(eq(schema.userBranchRole.userId, u.id))
        .limit(1);
      return r?.branchId;
    });
    if (!firstBranch) httpError(403, 'NO_BRANCH_ACCESS');
    const dev = await ensureDevice(db, u.tenant_id, u.id, input.deviceId, input.deviceName, firstBranch);
    if ('error' in dev) httpError(403, dev.error!);

    const s = await issueSession(db, u.tenant_id, u.id, input.deviceId, crypto.randomUUID());
    if ('error' in s) httpError(403, s.error);
    await resetRateLimit(cache, db, rlKey);
    setRefreshCookie(c, s.refresh);
    return c.json(s.payload);
  })

  .post('/refresh', isPublic(), async (c) => {
    const { db } = c.get('deps');
    const token = getCookie(c, COOKIE);
    if (!token) httpError(401, 'NO_SESSION');
    const row = await findRefresh(db, sha256(token));
    if (!row) httpError(401, 'NO_SESSION');
    if (row.used_at) {
      // Reuse of a rotated token: assume theft and revoke the whole family.
      await revokeFamily(db, row.tenant_id, row.family_id);
      deleteCookie(c, COOKIE, { path: '/api/auth' });
      httpError(401, 'TOKEN_REUSED');
    }
    if (row.revoked_at || new Date(row.expires_at) < new Date()) httpError(401, 'SESSION_EXPIRED');

    const blocked = await withTenant(db, row.tenant_id, async (tx) => {
      await tx.update(schema.refreshToken).set({ usedAt: new Date() }).where(eq(schema.refreshToken.id, row.id));
      const [u] = await tx.select().from(schema.appUser).where(eq(schema.appUser.id, row.user_id));
      const [t] = await tx.select().from(schema.tenant).where(eq(schema.tenant.id, row.tenant_id));
      const d = row.device_id
        ? (await tx.select().from(schema.device).where(eq(schema.device.id, row.device_id)))[0]
        : undefined;
      if (!u?.active || t?.status !== 'active') return 'ACCOUNT_DISABLED';
      if (d?.revokedAt) return 'DEVICE_REVOKED';
      return null;
    });
    if (blocked) {
      await revokeFamily(db, row.tenant_id, row.family_id);
      httpError(403, blocked);
    }
    const s = await issueSession(db, row.tenant_id, row.user_id, row.device_id, row.family_id);
    if ('error' in s) httpError(403, s.error);
    setRefreshCookie(c, s.refresh);
    return c.json(s.payload);
  })

  .post('/logout', isPublic(), async (c) => {
    const { db } = c.get('deps');
    const token = getCookie(c, COOKIE);
    if (token) {
      const row = await findRefresh(db, sha256(token));
      if (row) await revokeFamily(db, row.tenant_id, row.family_id);
    }
    deleteCookie(c, COOKIE, { path: '/api/auth' });
    return c.json({ ok: true });
  })

  .post('/powersync-token', requireCap('authenticated'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    if (!a.did) httpError(400, 'DEVICE_REQUIRED');
    const revoked = await withTenant(db, a.tid, async (tx) => {
      const [d] = await tx
        .select({ id: schema.device.id })
        .from(schema.device)
        .where(and(eq(schema.device.id, a.did!), isNull(schema.device.revokedAt)));
      return !d;
    });
    if (revoked) httpError(403, 'DEVICE_REVOKED');
    const token = await signPowerSync({
      sub: a.sub,
      tenantId: a.tid,
      branchIds: Object.keys(a.roles),
      deviceId: a.did,
    });
    return c.json({ token, endpoint: config.powersyncUrl });
  });

function setRefreshCookie(c: Parameters<typeof setCookie>[0], token: string) {
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'Strict',
    path: '/api/auth',
    maxAge: config.refreshTtlDays * 86400,
  });
}
