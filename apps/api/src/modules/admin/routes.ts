import { Hono } from 'hono';
import { and, count, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { schema, withTenant } from '@lubriflow/db';
import { canGrant, resolveSettings, ROLES, TenantSettings, uuidv7, type Role } from '@lubriflow/domain';
import type { Env } from '../../http/context.ts';
import { httpError } from '../../http/errors.ts';
import { requireCap } from '../../http/security.ts';
import { body } from '../../http/validate.ts';
import { hashSecret } from '../../auth/passwords.ts';
import { revokeUserSessions } from '../../auth/session.ts';

const { tenant, branch, bay, terminal, documentSeries, appUser, userBranchRole, collaborator, device, refreshToken } =
  schema;

const Pin = z.string().regex(/^\d{4,6}$/, 'PIN de 4 a 6 dígitos');
const RoleAssignment = z.object({ branchId: z.uuid(), role: z.enum(ROLES) });

function assertGrants(granter: Record<string, Role>, assignments: { branchId: string; role: Role }[]) {
  for (const a of assignments) {
    const mine = granter[a.branchId];
    if (!mine || !canGrant(mine, a.role))
      httpError(403, 'PRIVILEGE_ESCALATION', `cannot grant ${a.role} in ${a.branchId}`);
  }
}

export const adminRoutes = new Hono<Env>()
  .get('/branches', requireCap('authenticated'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const rows = await withTenant(db, a.tid, (tx) => tx.select().from(branch).orderBy(branch.createdAt));
    return c.json(rows);
  })

  .post('/branches', requireCap('branch.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({
        name: z.string().min(1),
        address: z.string().optional(),
        attendanceMethod: z.enum(['qr', 'geofence', 'selfie']).default('qr'),
        latitude: z.string().optional(),
        longitude: z.string().optional(),
      }),
    );
    const created = await withTenant(db, a.tid, async (tx) => {
      const [t] = await tx.select().from(tenant).where(eq(tenant.id, a.tid));
      const [{ n }] = (await tx.select({ n: count() }).from(branch).where(eq(branch.active, true))) as [{ n: number }];
      if (n >= t!.maxBranches) httpError(409, 'PLAN_LIMIT', 'branch limit reached for the plan');
      const id = uuidv7();
      const [b] = await tx
        .insert(branch)
        .values({ id, tenantId: a.tid, ...input })
        .returning();
      // The creator (OWN) gets OWN on the new branch.
      await tx
        .insert(userBranchRole)
        .values({ id: uuidv7(), tenantId: a.tid, userId: a.sub, branchId: id, role: 'OWN' });
      return b;
    });
    return c.json(created, 201);
  })

  .post('/bays', requireCap('branch.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({ branchId: z.uuid(), name: z.string().min(1), kind: z.enum(['lube', 'wash']) }),
    );
    const [row] = await withTenant(db, a.tid, (tx) =>
      tx
        .insert(bay)
        .values({ id: uuidv7(), tenantId: a.tid, ...input })
        .returning(),
    );
    return c.json(row, 201);
  })

  .post('/terminals', requireCap('branch.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({ branchId: z.uuid(), name: z.string().min(1), deviceId: z.uuid().optional() }),
    );
    const [row] = await withTenant(db, a.tid, (tx) =>
      tx
        .insert(terminal)
        .values({
          id: uuidv7(),
          tenantId: a.tid,
          branchId: input.branchId,
          name: input.name,
          deviceId: input.deviceId ?? null,
        })
        .returning(),
    );
    return c.json(row, 201);
  })

  .post('/series', requireCap('branch.manage', 'tenant'), async (c) => {
    const { db, cache } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({
        terminalId: z.uuid(),
        docType: z.enum(['boleta', 'factura', 'nc_b', 'nc_f']),
        code: z.string(),
      }),
    );
    const re = input.docType === 'boleta' || input.docType === 'nc_b' ? /^B[A-Z0-9]{3}$/ : /^F[A-Z0-9]{3}$/;
    if (!re.test(input.code)) httpError(422, 'VALIDATION_FAILED', 'code: invalid series code for the document type');
    const release = await cache.lock(cache.tkey(a.tid, 'lock:series'), 10_000);
    if (!release && cache.ready) httpError(409, 'CONFLICT', 'series are being edited');
    try {
      const row = await withTenant(db, a.tid, async (tx) => {
        const [t] = await tx.select().from(terminal).where(eq(terminal.id, input.terminalId));
        if (!t) httpError(404, 'NOT_FOUND');
        const [taken] = await tx
          .select({ id: documentSeries.id })
          .from(documentSeries)
          .where(eq(documentSeries.code, input.code));
        if (taken) httpError(409, 'SERIES_TAKEN', 'series code already used in this tenant');
        const [dup] = await tx
          .select({ id: documentSeries.id })
          .from(documentSeries)
          .where(
            and(
              eq(documentSeries.terminalId, t.id),
              eq(documentSeries.docType, input.docType),
              eq(documentSeries.active, true),
            ),
          );
        if (dup) httpError(409, 'SERIES_EXISTS', 'the terminal already has an active series of this type');
        const [r] = await tx
          .insert(documentSeries)
          .values({
            id: uuidv7(),
            tenantId: a.tid,
            branchId: t.branchId,
            terminalId: t.id,
            docType: input.docType,
            code: input.code,
            lastNumber: 0,
          })
          .returning();
        return r;
      });
      return c.json(row, 201);
    } catch (err) {
      const e = err as { code?: string; constraint?: string };
      if (e.code === '23505') {
        if (e.constraint === 'document_series_active_uq')
          httpError(409, 'SERIES_EXISTS', 'the terminal already has an active series of this type');
        httpError(409, 'SERIES_TAKEN', 'series code already used in this tenant');
      }
      throw err;
    } finally {
      await release?.();
    }
  })

  .put('/terminals/:id/device', requireCap('branch.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(c, z.object({ deviceId: z.uuid().nullable() }));
    const [row] = await withTenant(db, a.tid, async (tx) => {
      if (input.deviceId)
        await tx.update(terminal).set({ deviceId: null }).where(eq(terminal.deviceId, input.deviceId));
      return tx
        .update(terminal)
        .set({ deviceId: input.deviceId, updatedAt: new Date() })
        .where(eq(terminal.id, c.req.param('id')))
        .returning();
    });
    if (!row) httpError(404, 'NOT_FOUND');
    return c.json(row);
  })

  .get('/users', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const rows = await withTenant(db, a.tid, async (tx) => {
      const users = await tx
        .select({ id: appUser.id, email: appUser.email, fullName: appUser.fullName, active: appUser.active })
        .from(appUser);
      const roles = await tx.select().from(userBranchRole);
      return users.map((u) => ({
        ...u,
        roles: roles.filter((r) => r.userId === u.id).map((r) => ({ branchId: r.branchId, role: r.role })),
      }));
    });
    return c.json(rows);
  })

  .post('/users', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({
        email: z.email(),
        fullName: z.string().min(1),
        password: z.string().min(10),
        roles: z.array(RoleAssignment).min(1),
      }),
    );
    assertGrants(a.roles, input.roles);
    const id = uuidv7();
    const passwordHash = await hashSecret(input.password);
    try {
      await withTenant(db, a.tid, async (tx) => {
        await tx
          .insert(appUser)
          .values({ id, tenantId: a.tid, email: input.email.toLowerCase(), fullName: input.fullName, passwordHash });
        await tx
          .insert(userBranchRole)
          .values(input.roles.map((r) => ({ id: uuidv7(), tenantId: a.tid, userId: id, ...r })));
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') httpError(409, 'EMAIL_TAKEN');
      throw err;
    }
    return c.json({ id }, 201);
  })

  .put('/users/:id/roles', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const userId = c.req.param('id');
    const input = await body(c, z.object({ roles: z.array(RoleAssignment) }));
    assertGrants(a.roles, input.roles);
    await withTenant(db, a.tid, async (tx) => {
      const current = await tx.select().from(userBranchRole).where(eq(userBranchRole.userId, userId));
      // Removing a role is also a grant decision on that branch.
      assertGrants(
        a.roles,
        current.map((r) => ({ branchId: r.branchId, role: r.role as Role })),
      );
      await tx.delete(userBranchRole).where(eq(userBranchRole.userId, userId));
      if (input.roles.length) {
        await tx
          .insert(userBranchRole)
          .values(input.roles.map((r) => ({ id: uuidv7(), tenantId: a.tid, userId, ...r })));
      }
      await assertOwnerRemains(tx);
    });
    await revokeUserSessions(db, a.tid, userId);
    return c.json({ ok: true });
  })

  .post('/users/:id/deactivate', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const userId = c.req.param('id');
    await withTenant(db, a.tid, async (tx) => {
      const current = await tx.select().from(userBranchRole).where(eq(userBranchRole.userId, userId));
      assertGrants(
        a.roles,
        current.map((r) => ({ branchId: r.branchId, role: r.role as Role })),
      );
      await tx.update(appUser).set({ active: false, updatedAt: new Date() }).where(eq(appUser.id, userId));
      await assertOwnerRemains(tx);
    });
    await revokeUserSessions(db, a.tid, userId); // RN: deactivation revokes sessions
    return c.json({ ok: true });
  })

  .post('/collaborators', requireCap('collaborators.manage'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({
        fullName: z.string().min(1),
        role: z.enum(['OPR', 'CSH', 'MGR']).default('OPR'),
        pin: Pin.optional(),
        docNumber: z.string().optional(),
        phone: z.string().optional(),
        userId: z.uuid().optional(),
      }),
    );
    if (!canGrant(a.role!, input.role)) httpError(403, 'PRIVILEGE_ESCALATION');
    const id = uuidv7();
    const pinHash = input.pin ? await hashSecret(input.pin) : null;
    await withTenant(db, a.tid, (tx) =>
      tx.insert(collaborator).values({
        id,
        tenantId: a.tid,
        branchId: a.branchId!,
        fullName: input.fullName,
        role: input.role,
        pinHash,
        pinUpdatedAt: pinHash ? new Date() : null,
        docNumber: input.docNumber,
        phone: input.phone,
        userId: input.userId,
      }),
    );
    return c.json({ id }, 201);
  })

  .put('/collaborators/:id/pin', requireCap('collaborators.manage'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const { pin } = await body(c, z.object({ pin: Pin }));
    const pinHash = await hashSecret(pin);
    const [row] = await withTenant(db, a.tid, (tx) =>
      tx
        .update(collaborator)
        .set({ pinHash, pinUpdatedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(collaborator.id, c.req.param('id')), eq(collaborator.branchId, a.branchId!)))
        .returning({ id: collaborator.id }),
    );
    if (!row) httpError(404, 'NOT_FOUND');
    return c.json({ ok: true });
  })

  .post('/collaborators/:id/deactivate', requireCap('collaborators.manage'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    await withTenant(db, a.tid, (tx) =>
      tx
        .update(collaborator)
        .set({ active: false, pinHash: null, updatedAt: new Date() })
        .where(and(eq(collaborator.id, c.req.param('id')), eq(collaborator.branchId, a.branchId!))),
    );
    return c.json({ ok: true });
  })

  .get('/devices', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    return c.json(await withTenant(db, a.tid, (tx) => tx.select().from(device).orderBy(device.createdAt)));
  })

  .put('/devices/:id', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const input = await body(
      c,
      z.object({ kind: z.enum(['personal', 'shared']), branchId: z.uuid(), name: z.string().min(1).optional() }),
    );
    if (!a.roles[input.branchId] || !canGrant(a.roles[input.branchId]!, 'CSH')) httpError(403, 'FORBIDDEN');
    const [row] = await withTenant(db, a.tid, (tx) =>
      tx
        .update(device)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(device.id, c.req.param('id')))
        .returning(),
    );
    if (!row) httpError(404, 'NOT_FOUND');
    return c.json(row);
  })

  .post('/devices/:id/revoke', requireCap('users.manage', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const id = c.req.param('id');
    await withTenant(db, a.tid, async (tx) => {
      await tx.update(device).set({ revokedAt: new Date(), updatedAt: new Date() }).where(eq(device.id, id));
      await tx
        .update(refreshToken)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshToken.deviceId, id), isNull(refreshToken.revokedAt)));
    });
    return c.json({ ok: true });
  })

  .get('/settings', requireCap('authenticated'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const [t] = await withTenant(db, a.tid, (tx) => tx.select().from(tenant).where(eq(tenant.id, a.tid)));
    return c.json(resolveSettings(t?.settings));
  })

  .put('/settings', requireCap('tenant.configure', 'tenant'), async (c) => {
    const { db, cache } = c.get('deps');
    const a = c.get('auth');
    const patch = await body(c, TenantSettings.partial());
    const next = await withTenant(db, a.tid, async (tx) => {
      const [t] = await tx.select().from(tenant).where(eq(tenant.id, a.tid));
      const merged = resolveSettings({ ...resolveSettings(t?.settings), ...patch });
      await tx.update(tenant).set({ settings: merged, updatedAt: new Date() }).where(eq(tenant.id, a.tid));
      return merged;
    });
    await cache.del(cache.tkey(a.tid, 'config'));
    return c.json(next);
  });

/** RN-040: a tenant always keeps at least one active OWN. */
async function assertOwnerRemains(tx: Parameters<Parameters<typeof withTenant>[2]>[0]) {
  const owners = await tx
    .select({ id: appUser.id })
    .from(appUser)
    .innerJoin(userBranchRole, eq(userBranchRole.userId, appUser.id))
    .where(and(eq(appUser.active, true), eq(userBranchRole.role, 'OWN')));
  if (owners.length === 0) httpError(409, 'LAST_OWNER', 'the tenant must keep an active owner');
}
