import { and, eq, isNull, sql } from 'drizzle-orm';
import { schema, withTenant, type Db } from '@lubriflow/db';
import type { Role } from '@lubriflow/domain';
import { config } from '../config.ts';
import { newOpaqueToken, signAccess } from './tokens.ts';

const { appUser, branch, device, refreshToken, tenant, userBranchRole } = schema;

export type SessionPayload = {
  accessToken: string;
  user: { id: string; email: string; fullName: string };
  tenant: { id: string; name: string; settings: unknown };
  roles: Record<string, Role>;
  branches: { id: string; name: string }[];
  device: { id: string; kind: string; branchId: string } | null;
};

export async function loadRoles(db: Db, tenantId: string, userId: string) {
  return withTenant(db, tenantId, async (tx) => {
    const rows = await tx
      .select({ branchId: userBranchRole.branchId, role: userBranchRole.role, name: branch.name })
      .from(userBranchRole)
      .innerJoin(branch, eq(branch.id, userBranchRole.branchId))
      .where(and(eq(userBranchRole.userId, userId), eq(branch.active, true)));
    const roles: Record<string, Role> = {};
    for (const r of rows) roles[r.branchId] = r.role as Role;
    return { roles, branches: rows.map((r) => ({ id: r.branchId, name: r.name })) };
  });
}

/** Registers the device on first login; refuses revoked or foreign devices. */
export async function ensureDevice(
  db: Db,
  tenantId: string,
  userId: string,
  deviceId: string,
  deviceName: string,
  defaultBranchId: string,
) {
  return withTenant(db, tenantId, async (tx) => {
    const [existing] = await tx.select().from(device).where(eq(device.id, deviceId));
    if (existing) {
      if (existing.revokedAt) return { error: 'DEVICE_REVOKED' as const };
      await tx.update(device).set({ lastSeenAt: new Date() }).where(eq(device.id, deviceId));
      return { device: existing };
    }
    // A device id from another tenant is invisible under RLS; the PK insert would fail.
    try {
      const [created] = await tx
        .insert(device)
        .values({
          id: deviceId,
          tenantId,
          branchId: defaultBranchId,
          name: deviceName,
          registeredBy: userId,
          lastSeenAt: new Date(),
        })
        .returning();
      return { device: created! };
    } catch {
      return { error: 'DEVICE_CONFLICT' as const };
    }
  });
}

export async function issueSession(
  db: Db,
  tenantId: string,
  userId: string,
  deviceId: string | null,
  familyId: string,
): Promise<{ payload: SessionPayload; refresh: string } | { error: string }> {
  const { roles, branches } = await loadRoles(db, tenantId, userId);
  if (branches.length === 0) return { error: 'NO_BRANCH_ACCESS' };
  const data = await withTenant(db, tenantId, async (tx) => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.id, userId));
    const [t] = await tx.select().from(tenant).where(eq(tenant.id, tenantId));
    const d = deviceId ? (await tx.select().from(device).where(eq(device.id, deviceId)))[0] : undefined;
    const { token, hash } = newOpaqueToken();
    await tx.insert(refreshToken).values({
      id: crypto.randomUUID(),
      tenantId,
      userId,
      deviceId,
      familyId,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + config.refreshTtlDays * 86400_000),
    });
    return { u: u!, t: t!, d, token };
  });
  const accessToken = await signAccess({ sub: userId, tid: tenantId, did: deviceId, roles });
  return {
    refresh: data.token,
    payload: {
      accessToken,
      user: { id: data.u.id, email: data.u.email, fullName: data.u.fullName },
      tenant: { id: data.t.id, name: data.t.tradeName ?? data.t.legalName, settings: data.t.settings },
      roles,
      branches,
      device: data.d ? { id: data.d.id, kind: data.d.kind, branchId: data.d.branchId } : null,
    },
  };
}

export async function revokeFamily(db: Db, tenantId: string, familyId: string) {
  await withTenant(db, tenantId, (tx) =>
    tx
      .update(refreshToken)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshToken.familyId, familyId), isNull(refreshToken.revokedAt))),
  );
}

export async function revokeUserSessions(db: Db, tenantId: string, userId: string) {
  await withTenant(db, tenantId, (tx) =>
    tx
      .update(refreshToken)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshToken.userId, userId), isNull(refreshToken.revokedAt))),
  );
}

export type RefreshRow = {
  id: string;
  tenant_id: string;
  user_id: string;
  device_id: string | null;
  family_id: string;
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
};

export async function findRefresh(db: Db, hash: string): Promise<RefreshRow | undefined> {
  const { rows } = await db.execute<RefreshRow>(sql`select * from auth_find_refresh(${hash})`);
  return rows[0];
}
