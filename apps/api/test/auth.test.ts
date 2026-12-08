import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '@lubriflow/domain';
import { addUser, api, createTenant, login, setupApp, truncateAll, type Fixture } from './helpers.ts';

const { app, deps, close } = setupApp();
let f: Fixture;
beforeAll(async () => {
  await truncateAll();
  f = await createTenant(deps.db);
});
afterAll(close);

const refresh = (cookie: string) => app.request('/api/auth/refresh', { method: 'POST', headers: { cookie } });

describe('auth', () => {
  it('logs in, registers the device and returns roles per branch', async () => {
    const { res, json } = await login(app, f.owner.email, f.owner.password);
    expect(res.status).toBe(200);
    expect(json.roles).toMatchObject({ [f.branchId]: 'OWN', [f.branch2Id]: 'OWN' });
    expect(json.device).toMatchObject({ kind: 'personal' });
  });

  it('rejects wrong credentials with a generic error', async () => {
    const bad = await login(app, f.owner.email, 'wrong password');
    const unknown = await login(app, 'nobody@test.pe', 'wrong password');
    expect(bad.res.status).toBe(401);
    expect(unknown.res.status).toBe(401);
    expect(bad.json).toEqual(unknown.json);
  });

  it('throttles repeated failures', async () => {
    const u = await addUser(deps.db, f.tenantId, [{ branchId: f.branchId, role: 'CSH' }]);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await login(app, u.email, 'nope')).res.status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const s = await login(app, f.owner.email, f.owner.password);
    const r1 = await refresh(s.cookie);
    expect(r1.status).toBe(200);
    const cookie2 = r1.headers.get('set-cookie')!.split(';')[0]!;
    expect(cookie2).not.toBe(s.cookie);
    const reuse = await refresh(s.cookie);
    expect(reuse.status).toBe(401);
    expect(((await reuse.json()) as { error: string }).error).toBe('TOKEN_REUSED');
    expect((await refresh(cookie2)).status).toBe(401); // whole family revoked
  });

  it('deactivating a user revokes their sessions', async () => {
    const u = await addUser(deps.db, f.tenantId, [{ branchId: f.branchId, role: 'CSH' }]);
    const s = await login(app, u.email, u.password);
    const owner = await login(app, f.owner.email, f.owner.password);
    expect((await api(app, owner.token).post(`/api/admin/users/${u.id}/deactivate`)).status).toBe(200);
    expect((await refresh(s.cookie)).status).toBe(401);
    expect((await login(app, u.email, u.password)).res.status).toBe(403);
  });

  it('a revoked device cannot log in or get a PowerSync token', async () => {
    const deviceId = uuidv7();
    const s = await login(app, f.owner.email, f.owner.password, deviceId);
    const ps = await api(app, s.token).post('/api/auth/powersync-token');
    expect(ps.status).toBe(200);
    expect((await api(app, s.token).post(`/api/admin/devices/${deviceId}/revoke`)).status).toBe(200);
    expect((await api(app, s.token).post('/api/auth/powersync-token')).status).toBe(403);
    expect((await login(app, f.owner.email, f.owner.password, deviceId)).res.status).toBe(403);
  });

  it('protects routes without a token', async () => {
    expect((await app.request('/api/admin/users')).status).toBe(401);
  });
});
