import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, api, createTenant, login, setupApp, truncateAll, type Fixture } from './helpers.ts';

const { app, deps, close } = setupApp();
let f: Fixture;
let ownerToken: string;
beforeAll(async () => {
  await truncateAll();
  f = await createTenant(deps.db);
  ownerToken = (await login(app, f.owner.email, f.owner.password)).token;
});
afterAll(close);

describe('admin (RN-040, RN-041 setup)', () => {
  it('MGR cannot grant MGR or OWN (no privilege escalation)', async () => {
    const mgr = await addUser(deps.db, f.tenantId, [{ branchId: f.branchId, role: 'MGR' }]);
    const t = (await login(app, mgr.email, mgr.password)).token;
    const res = await api(app, t).post('/api/admin/users', {
      email: 'x1@test.pe',
      fullName: 'X',
      password: 'long enough pw',
      roles: [{ branchId: f.branchId, role: 'MGR' }],
    });
    expect(res.status).toBe(403);
    const ok = await api(app, t).post('/api/admin/users', {
      email: 'x2@test.pe',
      fullName: 'X',
      password: 'long enough pw',
      roles: [{ branchId: f.branchId, role: 'CSH' }],
    });
    expect(ok.status).toBe(201);
  });

  it('the last owner cannot be deactivated', async () => {
    const res = await api(app, ownerToken).post(`/api/admin/users/${f.owner.id}/deactivate`);
    expect(res.status).toBe(409);
  });

  it('creates collaborators with a hashed PIN in the working branch', async () => {
    const res = await api(app, ownerToken, f.branchId).post('/api/admin/collaborators', {
      fullName: 'Op 1',
      pin: '1234',
    });
    expect(res.status).toBe(201);
    const bad = await api(app, ownerToken, f.branchId).post('/api/admin/collaborators', {
      fullName: 'Op 2',
      pin: '12',
    });
    expect(bad.status).toBe(422);
  });

  it('enforces the plan branch limit', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push((await api(app, ownerToken).post('/api/admin/branches', { name: `B${i}` })).status);
    expect(statuses).toEqual([201, 201, 201, 409]); // fixture plan allows 5, has 2
  });

  it('updates tenant settings with assumption defaults', async () => {
    const res = await api(app, ownerToken).put('/api/admin/settings', { discountApprovalRatio: 0.15 });
    expect(await res.json()).toMatchObject({
      discountApprovalRatio: 0.15,
      boletaDniThresholdCents: 70000,
      igvRate: 0.18,
    });
  });
});
