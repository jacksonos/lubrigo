import pg from 'pg';
import { schema, withTenant } from '@lubriflow/db';
import { uuidv7, type Role } from '@lubriflow/domain';
import { createApp } from '../src/app.ts';
import { createDeps } from '../src/deps.ts';
import { hashSecret } from '../src/auth/passwords.ts';

export const MIGRATOR_TEST_URL = 'postgres://lubriflow_migrator:lubriflow_migrator@127.0.0.1:54320/lubriflow_test';

export function setupApp() {
  const ctx = createDeps({ databaseUrl: process.env.DATABASE_URL });
  const app = createApp(ctx.deps);
  return { app, ...ctx };
}

export async function truncateAll() {
  const c = new pg.Client({ connectionString: MIGRATOR_TEST_URL });
  await c.connect();
  const { rows } = await c.query<{ t: string }>(
    `select string_agg(format('%I', tablename), ', ') as t from pg_tables where schemaname = 'public'`,
  );
  if (rows[0]?.t) await c.query(`truncate ${rows[0].t} cascade`);
  await c.end();
}

let rucSeq = 0;
/** Valid-looking unique RUC for fixtures (check digit not enforced at DB level). */
export function fakeRuc() {
  rucSeq += 1;
  return `20${String(Date.now()).slice(-6)}${String(rucSeq).padStart(3, '0')}`;
}

export type Fixture = {
  tenantId: string;
  branchId: string;
  branch2Id: string;
  owner: { id: string; email: string; password: string };
};

export async function createTenant(db: ReturnType<typeof setupApp>['deps']['db']): Promise<Fixture> {
  const tenantId = uuidv7();
  const branchId = uuidv7();
  const branch2Id = uuidv7();
  const owner = { id: uuidv7(), email: `own-${tenantId}@test.pe`, password: 'correct horse battery' };
  await withTenant(db, tenantId, async (tx) => {
    await tx.insert(schema.tenant).values({ id: tenantId, ruc: fakeRuc(), legalName: `T ${tenantId}`, maxBranches: 5 });
    await tx.insert(schema.branch).values([
      { id: branchId, tenantId, name: 'Principal' },
      { id: branch2Id, tenantId, name: 'Sucursal 2' },
    ]);
    await tx.insert(schema.appUser).values({
      id: owner.id,
      tenantId,
      email: owner.email,
      fullName: 'Owner',
      passwordHash: await hashSecret(owner.password),
    });
    await tx.insert(schema.userBranchRole).values([
      { id: uuidv7(), tenantId, userId: owner.id, branchId, role: 'OWN' },
      { id: uuidv7(), tenantId, userId: owner.id, branchId: branch2Id, role: 'OWN' },
    ]);
  });
  return { tenantId, branchId, branch2Id, owner };
}

export async function addUser(
  db: ReturnType<typeof setupApp>['deps']['db'],
  tenantId: string,
  roles: { branchId: string; role: Role }[],
) {
  const id = uuidv7();
  const user = { id, email: `u-${id}@test.pe`, password: 'another long password' };
  await withTenant(db, tenantId, async (tx) => {
    await tx.insert(schema.appUser).values({
      id,
      tenantId,
      email: user.email,
      fullName: `User ${id}`,
      passwordHash: await hashSecret(user.password),
    });
    await tx.insert(schema.userBranchRole).values(roles.map((r) => ({ id: uuidv7(), tenantId, userId: id, ...r })));
  });
  return user;
}

type App = ReturnType<typeof setupApp>['app'];

export async function login(app: App, email: string, password: string, deviceId = uuidv7()) {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, deviceId, deviceName: 'test' }),
  });
  const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
  const json = (await res.json()) as { accessToken: string; [k: string]: unknown };
  return { res, json, cookie, token: json.accessToken, deviceId };
}

export function api(app: App, token: string, branchId?: string) {
  const headers = (extra: Record<string, string> = {}) => ({
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    ...(branchId ? { 'x-branch-id': branchId } : {}),
    ...extra,
  });
  return {
    get: (path: string) => app.request(path, { headers: headers() }),
    post: (path: string, body?: unknown) =>
      app.request(path, { method: 'POST', headers: headers(), body: JSON.stringify(body ?? {}) }),
    put: (path: string, body?: unknown) =>
      app.request(path, { method: 'PUT', headers: headers(), body: JSON.stringify(body ?? {}) }),
  };
}

export function command(
  f: { tenantId: string; branchId: string; deviceId: string; actorId: string; actorKind?: 'user' | 'collaborator' },
  type: string,
  payload: unknown,
  extra: Partial<{ id: string; version: number; deviceSeq: number; clientTs: string }> = {},
) {
  return {
    id: extra.id ?? uuidv7(),
    type,
    version: extra.version ?? 1,
    payload,
    tenantId: f.tenantId,
    branchId: f.branchId,
    deviceId: f.deviceId,
    actorId: f.actorId,
    actorKind: f.actorKind ?? 'user',
    deviceSeq: extra.deviceSeq ?? 1,
    clientTs: extra.clientTs ?? new Date().toISOString(),
  };
}

/** Seeds a small catalog via the REST API: one lube service with prices, one oil, a bay and an operator. */
export async function seedCatalog(app: App, token: string, branchId: string) {
  const call = api(app, token, branchId);
  const svc = (await (
    await call.post('/api/catalog/services', {
      name: 'Cambio de aceite',
      line: 'lube',
      standardMinutes: 30,
      intervalKm: 5000,
      intervalDays: 180,
    })
  ).json()) as { id: string };
  await call.put(`/api/catalog/services/${svc.id}/prices`, {
    branchId,
    prices: [
      { vehicleType: 'car', priceCents: 12000 },
      { vehicleType: 'suv', priceCents: 15000 },
    ],
  });
  const oil = (await (
    await call.post('/api/catalog/products', {
      name: 'Aceite 10W-40',
      category: 'oil',
      baseUnit: 'L',
      fractionable: true,
      viscosity: '10W-40',
    })
  ).json()) as { id: string };
  await call.put(`/api/catalog/products/${oil.id}/price`, { branchId, priceCents: 3500 });
  await call.put(`/api/catalog/services/${svc.id}/recipe`, { items: [{ productId: oil.id, qtyBase: 4 }] });
  const wash = (await (
    await call.post('/api/catalog/services', { name: 'Lavado full', line: 'wash', standardMinutes: 40 })
  ).json()) as { id: string };
  await call.put(`/api/catalog/services/${wash.id}/prices`, {
    branchId,
    prices: [{ vehicleType: 'car', priceCents: 3000 }],
  });
  const bay = (await (await call.post('/api/admin/bays', { branchId, name: 'Rampa 1', kind: 'lube' })).json()) as {
    id: string;
  };
  const bay2 = (await (await call.post('/api/admin/bays', { branchId, name: 'Rampa 2', kind: 'lube' })).json()) as {
    id: string;
  };
  const op = (await (await call.post('/api/admin/collaborators', { fullName: 'Op Uno', pin: '1234' })).json()) as {
    id: string;
  };
  return { serviceId: svc.id, oilId: oil.id, washId: wash.id, bayId: bay.id, bay2Id: bay2.id, operatorId: op.id };
}
