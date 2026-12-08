import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { schema, withTenant } from '@lubriflow/db';
import { reject, uuidv7 } from '@lubriflow/domain';
import { defineCommand } from '../src/sync/registry.ts';
import { dispatchOutbox } from '../src/infra/outbox.ts';
import { Queues } from '../src/infra/queue.ts';
import { addUser, api, command, createTenant, login, setupApp, truncateAll, type Fixture } from './helpers.ts';

// Test-only commands.
defineCommand({
  type: 'TestEmit',
  version: 1,
  cap: 'board.view',
  schema: z.object({ key: z.string() }),
  async handle(tx, ctx, p) {
    await tx
      .insert(schema.alert)
      .values({ id: uuidv7(), tenantId: ctx.tenantId, branchId: ctx.branchId, kind: 'test', message: p.key });
    await ctx.emit('test', `test-${p.key}`, { key: p.key });
  },
});
defineCommand({
  type: 'TestReject',
  version: 1,
  cap: 'board.view',
  schema: z.object({}),
  async handle() {
    reject('STALE_STATE', 'nope');
  },
});
defineCommand({
  type: 'TestBoom',
  version: 1,
  cap: 'board.view',
  schema: z.object({}),
  async handle() {
    throw new TypeError('bug');
  },
});
defineCommand({ type: 'TestOwnerOnly', version: 1, cap: 'tenant.configure', schema: z.object({}), async handle() {} });

const { app, deps, close } = setupApp();
let f: Fixture;
let s: Awaited<ReturnType<typeof login>>;
beforeAll(async () => {
  await truncateAll();
  f = await createTenant(deps.db);
  s = await login(app, f.owner.email, f.owner.password);
});
afterAll(close);

const send = (token: string, commands: unknown[]) => api(app, token).post('/api/sync/commands', { commands });
const base = () => ({ tenantId: f.tenantId, branchId: f.branchId, deviceId: s.deviceId, actorId: f.owner.id });

describe('command ingest (ADR-002)', () => {
  it('applies a command and replays it idempotently (AC-F0-02)', async () => {
    const c = command(base(), 'TestEmit', { key: 'k1' });
    const r1 = (await (await send(s.token, [c, c])).json()) as { results: { result: string; duplicate: boolean }[] };
    expect(r1.results).toEqual([
      { id: c.id, result: 'applied', duplicate: false },
      { id: c.id, result: 'applied', duplicate: true },
    ]);
    const r2 = (await (await send(s.token, [c])).json()) as { results: { duplicate: boolean }[] };
    expect(r2.results[0]?.duplicate).toBe(true);
    const n = await withTenant(
      deps.db,
      f.tenantId,
      async (tx) =>
        (await tx.execute<{ n: number }>(sql`select count(*)::int as n from alert where message = 'k1'`)).rows[0]!.n,
    );
    expect(n).toBe(1);
  });

  it('rejects with 200 and a code; rejections are logged and replay the same', async () => {
    const c = command(base(), 'TestReject', {});
    const res = await send(s.token, [c, c]);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { rejectCode: string; duplicate: boolean }[] };
    expect(body.results.map((r) => [r.rejectCode, r.duplicate])).toEqual([
      ['STALE_STATE', false],
      ['STALE_STATE', true],
    ]);
  });

  it('turns unexpected handler errors into INTERNAL_ERROR plus a critical alert (never blocks the device)', async () => {
    const c = command(base(), 'TestBoom', {});
    const res = await send(s.token, [c]);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { results: { rejectCode: string }[] }).results[0]?.rejectCode).toBe('INTERNAL_ERROR');
    const alerts = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.alert).where(eq(schema.alert.kind, 'command_internal_error')),
    );
    expect(alerts).toHaveLength(1);
  });

  it('rejects unknown types, bad versions, bad payloads, foreign scope and missing capability', async () => {
    const cmds = [
      command(base(), 'Nope', {}),
      command(base(), 'TestEmit', { key: 'x' }, { version: 9 }),
      command(base(), 'TestEmit', { wrong: true }),
      command({ ...base(), branchId: uuidv7() }, 'TestEmit', { key: 'y' }),
      { ...command(base(), 'TestEmit', { key: 'z' }), tenantId: uuidv7() },
    ];
    const res = (await (await send(s.token, cmds)).json()) as { results: { rejectCode: string }[] };
    expect(res.results.map((r) => r.rejectCode)).toEqual([
      'UNKNOWN_COMMAND',
      'UNSUPPORTED_VERSION',
      'INVALID_COMMAND',
      'FORBIDDEN_SCOPE',
      'FORBIDDEN_SCOPE',
    ]);

    const csh = await addUser(deps.db, f.tenantId, [{ branchId: f.branchId, role: 'CSH' }]);
    const cs = await login(app, csh.email, csh.password);
    const r = (await (
      await send(cs.token, [command({ ...base(), deviceId: cs.deviceId, actorId: csh.id }, 'TestOwnerOnly', {})])
    ).json()) as {
      results: { rejectCode: string }[];
    };
    expect(r.results[0]?.rejectCode).toBe('FORBIDDEN');
  });

  it('accepts collaborator actors only on shared devices of their branch', async () => {
    const created = await api(app, s.token, f.branchId).post('/api/admin/collaborators', {
      fullName: 'Op',
      pin: '4321',
    });
    const { id: colId } = (await created.json()) as { id: string };
    const asCol = { ...base(), actorId: colId, actorKind: 'collaborator' as const };
    let r = (await (await send(s.token, [command(asCol, 'TestEmit', { key: 'c1' })])).json()) as {
      results: { result: string; rejectCode?: string }[];
    };
    expect(r.results[0]?.rejectCode).toBe('FORBIDDEN_SCOPE'); // personal device
    await api(app, s.token).put(`/api/admin/devices/${s.deviceId}`, { kind: 'shared', branchId: f.branchId });
    r = (await (await send(s.token, [command(asCol, 'TestEmit', { key: 'c2' })])).json()) as {
      results: { result: string }[];
    };
    expect(r.results[0]?.result).toBe('applied');
  });

  it('flags device clock skew', async () => {
    const old = new Date(Date.now() - 3600_000).toISOString();
    await send(s.token, [command(base(), 'TestEmit', { key: 'skew' }, { clientTs: old })]);
    const alerts = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.alert).where(eq(schema.alert.kind, 'clock_skew')),
    );
    expect(alerts.length).toBe(1);
  });
});

describe('outbox (ADR-004, AC-F0-05)', () => {
  it('keeps rows while redis-queue is down and dispatches them once it is back, without duplicates', async () => {
    await send(s.token, [command(base(), 'TestEmit', { key: 'ob1' })]);
    const down = new Queues('redis://127.0.0.1:1');
    expect(await dispatchOutbox(deps.db, down)).toBe(0);
    await down.close();

    const up = new Queues('redis://127.0.0.1:63791');
    await new Promise((r) => setTimeout(r, 300));
    await up
      .queue('test')
      .obliterate({ force: true })
      .catch(() => {});
    let n = 0;
    while ((await dispatchOutbox(deps.db, up)) > 0) n++;
    expect(n).toBeGreaterThan(0);
    const job = await up.queue('test').getJob('test-ob1');
    expect(job?.data).toMatchObject({ key: 'ob1', tenantId: f.tenantId });
    expect(await dispatchOutbox(deps.db, up)).toBe(0);
    await up.close();
  });
});
