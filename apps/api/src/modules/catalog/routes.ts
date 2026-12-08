// Catalog administration (M-02). Online only: price changes require connection (RN-044).
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { schema, withTenant } from '@lubriflow/db';
import { uuidv7, VEHICLE_TYPES } from '@lubriflow/domain';
import type { Env } from '../../http/context.ts';
import { requireCap } from '../../http/security.ts';
import { body } from '../../http/validate.ts';
import { httpError } from '../../http/errors.ts';

const { service, servicePrice, product, productPrice, serviceRecipe, combo, comboItem, comboPrice, checklistTemplate } =
  schema;

const PriceList = z.object({
  branchId: z.uuid(),
  prices: z.array(z.object({ vehicleType: z.enum(VEHICLE_TYPES), priceCents: z.number().int().nonnegative() })),
});

export const catalogRoutes = new Hono<Env>()
  .post('/services', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(
      c,
      z.object({
        id: z.uuid().optional(),
        name: z.string().trim().min(1).max(120),
        line: z.enum(['lube', 'wash']),
        standardMinutes: z.number().int().min(0).max(600),
        intervalKm: z.number().int().positive().nullish(),
        intervalDays: z.number().int().positive().nullish(),
        active: z.boolean().default(true),
      }),
    );
    const id = p.id ?? uuidv7();
    const values = {
      name: p.name,
      line: p.line,
      standardMinutes: p.standardMinutes,
      intervalKm: p.intervalKm ?? null,
      intervalDays: p.intervalDays ?? null,
      active: p.active,
    };
    await withTenant(db, a.tid, (tx) =>
      tx
        .insert(service)
        .values({ id, tenantId: a.tid, ...values })
        .onConflictDoUpdate({ target: service.id, set: { ...values, updatedAt: new Date() } }),
    );
    return c.json({ id }, 201);
  })

  .put('/services/:id/prices', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(c, PriceList);
    if (!a.roles[p.branchId]) httpError(403, 'FORBIDDEN');
    await withTenant(db, a.tid, async (tx) => {
      for (const pr of p.prices) {
        await tx
          .insert(servicePrice)
          .values({
            id: uuidv7(),
            tenantId: a.tid,
            serviceId: c.req.param('id'),
            branchId: p.branchId,
            vehicleType: pr.vehicleType,
            priceCents: pr.priceCents,
          })
          .onConflictDoUpdate({
            target: [servicePrice.serviceId, servicePrice.branchId, servicePrice.vehicleType],
            set: { priceCents: pr.priceCents, updatedAt: new Date() },
          });
      }
    });
    return c.json({ ok: true });
  })

  .put('/services/:id/recipe', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(
      c,
      z.object({ items: z.array(z.object({ productId: z.uuid(), qtyBase: z.number().positive() })) }),
    );
    const serviceId = c.req.param('id');
    await withTenant(db, a.tid, async (tx) => {
      await tx.delete(serviceRecipe).where(eq(serviceRecipe.serviceId, serviceId));
      if (p.items.length)
        await tx.insert(serviceRecipe).values(p.items.map((i) => ({ id: uuidv7(), tenantId: a.tid, serviceId, ...i })));
    });
    return c.json({ ok: true });
  })

  .post('/products', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(
      c,
      z.object({
        id: z.uuid().optional(),
        sku: z.string().trim().max(40).nullish(),
        name: z.string().trim().min(1).max(160),
        brand: z.string().trim().max(60).nullish(),
        category: z.enum(['oil', 'filter', 'wash_supply', 'accessory', 'other']),
        baseUnit: z.enum(['L', 'und', 'ml', 'kg', 'gal']),
        fractionable: z.boolean().default(false),
        viscosity: z.string().max(20).nullish(),
        spec: z.string().max(60).nullish(),
        sellable: z.boolean().default(true),
        active: z.boolean().default(true),
      }),
    );
    const id = p.id ?? uuidv7();
    const { id: _id, ...rest } = p;
    const values = {
      ...rest,
      sku: rest.sku ?? null,
      brand: rest.brand ?? null,
      viscosity: rest.viscosity ?? null,
      spec: rest.spec ?? null,
    };
    await withTenant(db, a.tid, (tx) =>
      tx
        .insert(product)
        .values({ id, tenantId: a.tid, ...values })
        .onConflictDoUpdate({ target: product.id, set: { ...values, updatedAt: new Date() } }),
    );
    return c.json({ id }, 201);
  })

  .put('/products/:id/price', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(c, z.object({ branchId: z.uuid(), priceCents: z.number().int().nonnegative() }));
    if (!a.roles[p.branchId]) httpError(403, 'FORBIDDEN');
    await withTenant(db, a.tid, (tx) =>
      tx
        .insert(productPrice)
        .values({
          id: uuidv7(),
          tenantId: a.tid,
          productId: c.req.param('id'),
          branchId: p.branchId,
          priceCents: p.priceCents,
        })
        .onConflictDoUpdate({
          target: [productPrice.productId, productPrice.branchId],
          set: { priceCents: p.priceCents, updatedAt: new Date() },
        }),
    );
    return c.json({ ok: true });
  })

  .post('/combos', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(
      c,
      z.object({
        id: z.uuid().optional(),
        name: z.string().trim().min(1).max(120),
        active: z.boolean().default(true),
        items: z
          .array(z.object({ itemKind: z.enum(['service', 'product']), refId: z.uuid(), qty: z.number().positive() }))
          .min(1),
      }),
    );
    const id = p.id ?? uuidv7();
    await withTenant(db, a.tid, async (tx) => {
      await tx
        .insert(combo)
        .values({ id, tenantId: a.tid, name: p.name, active: p.active })
        .onConflictDoUpdate({ target: combo.id, set: { name: p.name, active: p.active, updatedAt: new Date() } });
      await tx.delete(comboItem).where(eq(comboItem.comboId, id));
      await tx.insert(comboItem).values(p.items.map((i) => ({ id: uuidv7(), tenantId: a.tid, comboId: id, ...i })));
    });
    return c.json({ id }, 201);
  })

  .put('/combos/:id/prices', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(c, PriceList);
    if (!a.roles[p.branchId]) httpError(403, 'FORBIDDEN');
    await withTenant(db, a.tid, async (tx) => {
      for (const pr of p.prices) {
        await tx
          .insert(comboPrice)
          .values({
            id: uuidv7(),
            tenantId: a.tid,
            comboId: c.req.param('id'),
            branchId: p.branchId,
            vehicleType: pr.vehicleType,
            priceCents: pr.priceCents,
          })
          .onConflictDoUpdate({
            target: [comboPrice.comboId, comboPrice.branchId, comboPrice.vehicleType],
            set: { priceCents: pr.priceCents, updatedAt: new Date() },
          });
      }
    });
    return c.json({ ok: true });
  })

  .put('/checklist', requireCap('catalog.edit', 'tenant'), async (c) => {
    const { db } = c.get('deps');
    const a = c.get('auth');
    const p = await body(
      c,
      z.object({
        items: z
          .array(z.object({ key: z.string().min(1).max(40), label: z.string().min(1).max(80) }))
          .min(1)
          .max(40),
      }),
    );
    await withTenant(db, a.tid, async (tx) => {
      const [existing] = await tx
        .select()
        .from(checklistTemplate)
        .where(and(eq(checklistTemplate.active, true)));
      if (existing)
        await tx
          .update(checklistTemplate)
          .set({ items: p.items, updatedAt: new Date() })
          .where(eq(checklistTemplate.id, existing.id));
      else
        await tx.insert(checklistTemplate).values({ id: uuidv7(), tenantId: a.tid, name: 'Principal', items: p.items });
    });
    return c.json({ ok: true });
  });
