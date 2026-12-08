import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema, withTenant } from '@lubriflow/db';
import { newTrackingToken, trackingHash, uuidv7 } from '@lubriflow/domain';
import { api, command, createTenant, login, seedCatalog, setupApp, truncateAll, type Fixture } from './helpers.ts';

const { app, deps, close } = setupApp();
let f: Fixture;
let s: Awaited<ReturnType<typeof login>>;
let cat: Awaited<ReturnType<typeof seedCatalog>>;

beforeAll(async () => {
  await truncateAll();
  f = await createTenant(deps.db);
  s = await login(app, f.owner.email, f.owner.password);
  cat = await seedCatalog(app, s.token, f.branchId);
});
afterAll(close);

type R = { results: { id: string; result: string; rejectCode?: string; detail?: string }[] };
const base = () => ({ tenantId: f.tenantId, branchId: f.branchId, deviceId: s.deviceId, actorId: f.owner.id });
async function send(...cmds: ReturnType<typeof command>[]) {
  return ((await (await api(app, s.token).post('/api/sync/commands', { commands: cmds })).json()) as R).results;
}
const cmd = (type: string, payload: unknown) => command(base(), type, payload);

async function newOrder(
  plate: string,
  opts: { km?: number; damages?: { note: string; photoId?: string | null }[] } = {},
) {
  const vehicleId = uuidv7();
  const customerId = uuidv7();
  const orderId = uuidv7();
  const token = newTrackingToken();
  const results = await send(
    cmd('UpsertCustomer', {
      customerId,
      docType: 'DNI',
      docNumber: String(10000000 + Math.floor(Math.random() * 8e7)),
      name: 'Juan Pérez',
      phone: '999888777',
      whatsappConsent: true,
    }),
    cmd('UpsertVehicle', { vehicleId, plate, vehicleType: 'car', make: 'Toyota', model: 'Yaris', customerId }),
    cmd('CreateOrder', {
      orderId,
      vehicleId,
      customerId,
      km: opts.km ?? 50000,
      fuelLevel: '1/2',
      damages: opts.damages ?? [],
      trackingTokenHash: await trackingHash(token),
      items: [{ itemId: uuidv7(), kind: 'service', refId: cat.serviceId, qty: 1, unitPriceCents: 12000 }],
    }),
  );
  return { orderId, vehicleId, customerId, token, results };
}

const status = async (orderId: string) =>
  withTenant(
    deps.db,
    f.tenantId,
    async (tx) => (await tx.select().from(schema.serviceOrder).where(eq(schema.serviceOrder.id, orderId)))[0]!,
  );

describe('service orders (AC-F1-01)', () => {
  it('creates an order queued with its price and standard minutes', async () => {
    const o = await newOrder('ABC-101');
    expect(o.results.map((r) => r.result)).toEqual(['applied', 'applied', 'applied']);
    const row = await status(o.orderId);
    expect(row).toMatchObject({
      status: 'queued',
      standardMinutes: 30,
      km: 50000,
      code: expect.stringMatching(/^OS-[0-9A-F]{6}$/),
    });
  });

  it('walks every valid transition and rejects the rest', async () => {
    const o = await newOrder('ABC-102');
    const go = (from: string, to: string, reason?: string) =>
      send(cmd('ChangeOrderStatus', { orderId: o.orderId, from, to, reason }));
    expect((await go('queued', 'in_progress'))[0]?.rejectCode).toBe('MISSING_ASSIGNMENT'); // RN-013
    expect(
      (await send(cmd('AssignOrder', { orderId: o.orderId, bayId: cat.bayId, collaboratorIds: [cat.operatorId] })))[0]
        ?.result,
    ).toBe('applied');
    expect((await go('queued', 'delivered'))[0]?.rejectCode).toBe('INVALID_TRANSITION');
    expect((await go('queued', 'in_progress'))[0]?.result).toBe('applied');
    expect((await go('queued', 'in_progress'))[0]?.rejectCode).toBe('STALE_STATE');
    expect((await go('in_progress', 'quality_check'))[0]?.result).toBe('applied');
    expect((await go('quality_check', 'in_progress'))[0]?.rejectCode).toBe('VALIDATION_FAILED'); // needs observations
    expect((await go('quality_check', 'in_progress', 'falta ajustar tapa'))[0]?.result).toBe('applied');
    expect((await go('in_progress', 'quality_check'))[0]?.result).toBe('applied');
    expect((await go('quality_check', 'ready'))[0]?.result).toBe('applied');
    expect((await go('ready', 'delivered'))[0]?.result).toBe('applied');
    expect((await go('delivered', 'cancelled', 'x'))[0]?.rejectCode).toBe('INVALID_TRANSITION'); // RN-016
    const v = await withTenant(
      deps.db,
      f.tenantId,
      async (tx) => (await tx.select().from(schema.vehicle).where(eq(schema.vehicle.id, o.vehicleId)))[0]!,
    );
    expect(v.nextServiceKm).toBe(55000); // next maintenance from interval_km
    const events = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.orderStatusEvent).where(eq(schema.orderStatusEvent.orderId, o.orderId)),
    );
    expect(events.map((e) => e.toStatus)).toEqual([
      'queued',
      'in_progress',
      'quality_check',
      'in_progress',
      'quality_check',
      'ready',
      'delivered',
    ]);
  });

  it('enforces check-in rules (RN-007, RN-012), prices (RN-009) and cancel rules (RN-017)', async () => {
    const photoless = await newOrder('ABC-103', { damages: [{ note: 'rayón puerta' }] });
    expect(photoless.results[2]?.rejectCode).toBe('VALIDATION_FAILED');

    const o = await newOrder('ABC-104', { km: 60000 });
    const lowerKm = await send(
      cmd('CreateOrder', {
        orderId: uuidv7(),
        vehicleId: o.vehicleId,
        km: 59000,
        trackingTokenHash: await trackingHash(newTrackingToken()),
        items: [],
      }),
    );
    expect(lowerKm[0]?.rejectCode).toBe('VALIDATION_FAILED');

    const noPrice = await send(
      cmd('AddOrderItem', {
        orderId: o.orderId,
        item: { itemId: uuidv7(), kind: 'service', refId: cat.washId, qty: 1, unitPriceCents: 1 },
      }),
    );
    expect(noPrice[0]?.result).toBe('applied'); // car has a wash price
    const suv = uuidv7();
    await send(cmd('UpsertVehicle', { vehicleId: suv, plate: 'SUV-001', vehicleType: 'suv' }));
    const suvOrder = await send(
      cmd('CreateOrder', {
        orderId: uuidv7(),
        vehicleId: suv,
        km: 1000,
        trackingTokenHash: await trackingHash(newTrackingToken()),
        items: [{ itemId: uuidv7(), kind: 'service', refId: cat.washId, qty: 1, unitPriceCents: 3000 }],
      }),
    );
    expect(suvOrder[0]?.rejectCode).toBe('NO_PRICE');

    expect(
      (await send(cmd('ChangeOrderStatus', { orderId: o.orderId, from: 'queued', to: 'cancelled' })))[0]?.rejectCode,
    ).toBe('VALIDATION_FAILED');
    expect(
      (
        await send(
          cmd('ChangeOrderStatus', { orderId: o.orderId, from: 'queued', to: 'cancelled', reason: 'cliente se fue' }),
        )
      )[0]?.result,
    ).toBe('applied');
  });

  it('extras need the customer approval before ready (RN-014)', async () => {
    const o = await newOrder('ABC-105');
    await send(
      cmd('AssignOrder', { orderId: o.orderId, bayId: cat.bay2Id, collaboratorIds: [cat.operatorId] }),
      cmd('ChangeOrderStatus', { orderId: o.orderId, from: 'queued', to: 'in_progress' }),
    );
    const extraId = uuidv7();
    await send(
      cmd('AddOrderItem', {
        orderId: o.orderId,
        item: { itemId: extraId, kind: 'product', refId: cat.oilId, qty: 0.5, unitPriceCents: 3500 },
      }),
    );
    const item = await withTenant(
      deps.db,
      f.tenantId,
      async (tx) =>
        (await tx.select().from(schema.serviceOrderItem).where(eq(schema.serviceOrderItem.id, extraId)))[0]!,
    );
    expect(item).toMatchObject({ isExtra: true, approval: 'pending' });
    await send(cmd('ChangeOrderStatus', { orderId: o.orderId, from: 'in_progress', to: 'quality_check' }));
    expect(
      (await send(cmd('ChangeOrderStatus', { orderId: o.orderId, from: 'quality_check', to: 'ready' })))[0]?.rejectCode,
    ).toBe('VALIDATION_FAILED');
    // Customer approves through the public link.
    const res = await app.request(`/api/public/track/${o.token}/extras/${extraId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(res.status).toBe(200);
    expect(
      (await send(cmd('ChangeOrderStatus', { orderId: o.orderId, from: 'quality_check', to: 'ready' })))[0]?.result,
    ).toBe('applied');
  });

  it('a second order cannot take a busy bay', async () => {
    const a = await newOrder('BAY-001');
    const b = await newOrder('BAY-002');
    await send(
      cmd('AssignOrder', { orderId: a.orderId, bayId: cat.bayId, collaboratorIds: [cat.operatorId] }),
      cmd('ChangeOrderStatus', { orderId: a.orderId, from: 'queued', to: 'in_progress' }),
    );
    expect(
      (await send(cmd('AssignOrder', { orderId: b.orderId, bayId: cat.bayId, collaboratorIds: [cat.operatorId] })))[0]
        ?.rejectCode,
    ).toBe('CONFLICT');
  });
});

describe('offline duplicates (AC-F1-05)', () => {
  it('merges a plate created on two tablets and keeps both orders working', async () => {
    const v1 = uuidv7();
    const v2 = uuidv7();
    await send(cmd('UpsertVehicle', { vehicleId: v1, plate: 'dup-777', vehicleType: 'car' }));
    const r = await send(
      cmd('UpsertVehicle', { vehicleId: v2, plate: 'DUP777', vehicleType: 'car', make: 'Kia' }),
      cmd('CreateOrder', {
        orderId: uuidv7(),
        vehicleId: v2,
        km: 100,
        trackingTokenHash: await trackingHash(newTrackingToken()),
        items: [],
      }),
    );
    expect(r.map((x) => x.result)).toEqual(['applied', 'applied']);
    const vehicles = await withTenant(deps.db, f.tenantId, (tx) =>
      tx.select().from(schema.vehicle).where(eq(schema.vehicle.plate, 'DUP777')),
    );
    expect(vehicles).toHaveLength(1);
    expect(vehicles[0]).toMatchObject({ id: v1, make: 'Kia' });
  });
});

describe('public tracking (AC-F1-04)', () => {
  it('shows status without personal data and the same 404 for invalid and unknown tokens', async () => {
    const o = await newOrder('PRV-123');
    const res = await app.request(`/api/public/track/${o.token}`);
    expect(res.status).toBe(200);
    const snap = (await res.json()) as Record<string, unknown>;
    expect(snap).toMatchObject({ status: 'queued', plate: 'PR***3', statusLabel: 'En cola' });
    const text = JSON.stringify(snap);
    expect(text).not.toContain('Juan');
    expect(text).not.toContain('999888777');
    expect(text).not.toContain('PRV123');
    const unknown = await app.request(`/api/public/track/${newTrackingToken()}`);
    const malformed = await app.request('/api/public/track/x');
    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(await unknown.json()).toEqual(await malformed.json());
  });

  it('expires 7 days after delivery (RN-018)', async () => {
    const o = await newOrder('EXP-123');
    await withTenant(deps.db, f.tenantId, (tx) =>
      tx
        .update(schema.serviceOrder)
        .set({ status: 'delivered', deliveredAt: new Date(Date.now() - 8 * 86400_000) })
        .where(eq(schema.serviceOrder.id, o.orderId)),
    );
    await deps.cache.del(deps.cache.tkey(f.tenantId, `track:${o.orderId}`));
    expect((await app.request(`/api/public/track/${o.token}`)).status).toBe(404);
  });
});

describe('files and lookup', () => {
  it('presigns only keys inside the tenant prefix', async () => {
    const ok = await api(app, s.token).post('/api/files/presign', {
      key: `t/${f.tenantId}/orders/x/p.jpg`,
      contentType: 'image/jpeg',
    });
    expect(ok.status).toBe(200);
    const bad = await api(app, s.token).post('/api/files/presign', {
      key: `t/${uuidv7()}/orders/x/p.jpg`,
      contentType: 'image/jpeg',
    });
    expect(bad.status).toBe(403);
  });
  it('looks up a RUC through the provider', async () => {
    const res = await api(app, s.token, f.branchId).get('/api/lookup/doc?type=RUC&number=20100070970');
    expect(await res.json()).toMatchObject({ docType: 'RUC', name: expect.stringContaining('EMPRESA') });
  });
});
