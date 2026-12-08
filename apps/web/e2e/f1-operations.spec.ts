import { expect, test } from '@playwright/test';
import { createTenant, pgAdmin, receive, seedOperations, tablet } from './fixtures.ts';

test('AC-F0-01: an order created offline on tablet A appears on B and in Postgres once', async ({ browser }) => {
  const t = createTenant();
  await seedOperations(t);
  const a = await tablet(browser, t);
  const b = await tablet(browser, t);
  await expect(a.page.getByRole('navigation').getByRole('link', { name: 'Recepción' })).toBeVisible();

  await a.ctx.setOffline(true);
  await receive(a.page, 'OFF-101');
  await expect(a.page.getByTestId('pending-commands')).toBeVisible();

  await b.page.getByRole('navigation').getByRole('link', { name: 'Tablero' }).click();
  await b.page.waitForTimeout(2000);
  await expect(b.page.getByTestId('card-OFF101')).toHaveCount(0);

  await a.ctx.setOffline(false);
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });
  await expect(b.page.getByTestId('card-OFF101')).toBeVisible();
  const db = pgAdmin();
  await db.connect();
  const r = await db.query(
    `select count(*)::int as n from service_order o join vehicle v on v.id = o.vehicle_id where v.plate = 'OFF101' and o.tenant_id = $1`,
    [t.tenantId],
  );
  expect(r.rows[0].n).toBe(1);
  await db.end();
});

test('AC-F1-02: a status change on one tablet reaches the other in under 2 s', async ({ browser }) => {
  const t = createTenant();
  await seedOperations(t);
  const a = await tablet(browser, t);
  const b = await tablet(browser, t);
  await receive(a.page, 'RTM-202');
  await a.page.getByTestId('assign-bay').selectOption({ label: 'Rampa 1' });
  await a.page.getByTestId('assign-Luis Operario').click();
  await a.page.getByTestId('assign-save').click();
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0);

  await b.page.getByRole('navigation').getByRole('link', { name: 'Tablero' }).click();
  await expect(b.page.getByTestId('col-queued').getByTestId('card-RTM202')).toBeVisible();
  const t0 = Date.now();
  await a.page.getByTestId('to-in_progress').click();
  await expect(b.page.getByTestId('col-in_progress').getByTestId('card-RTM202')).toBeVisible({ timeout: 5000 });
  const elapsed = Date.now() - t0;
  console.log(`AC-F1-02 propagation: ${elapsed} ms`);
  expect(elapsed).toBeLessThan(2000);
});

test('AC-F1-03: the customer approves an extra from the link and the shop sees it', async ({ browser }) => {
  const t = createTenant();
  await seedOperations(t);
  const a = await tablet(browser, t);
  const url = await receive(a.page, 'EXT-303');
  await a.page.getByTestId('assign-bay').selectOption({ label: 'Rampa 1' });
  await a.page.getByTestId('assign-Luis Operario').click();
  await a.page.getByTestId('assign-save').click();
  await a.page.getByTestId('to-in_progress').click();
  await a.page.getByTestId('add-item').click();
  await a.page.getByTestId('add-Lavado full').click();
  await expect(a.page.getByTestId('item-Lavado full')).toContainText('por aprobar');
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0);

  const customer = await browser.newPage();
  await customer.goto(url);
  await expect(customer.getByTestId('track-plate')).toHaveText('EX***3');
  await expect(customer.getByTestId('track-status')).toHaveText('En proceso');
  await customer.getByTestId('track-approve').click();
  await expect(customer.getByTestId('track-extras')).toHaveCount(0);

  await expect(a.page.getByTestId('item-Lavado full')).toContainText('aprobado (link)', { timeout: 10_000 });
  // Live update reaches the customer page too.
  await a.page.getByTestId('to-quality_check').click();
  await expect(customer.getByTestId('track-status')).toHaveText('Control de calidad', { timeout: 20_000 });
});

test('AC-F1-05: the same new plate created offline on two tablets ends as one vehicle', async ({ browser }) => {
  test.setTimeout(180_000);
  const t = createTenant();
  await seedOperations(t);
  const a = await tablet(browser, t);
  const b = await tablet(browser, t);
  await a.ctx.setOffline(true);
  await b.ctx.setOffline(true);
  await receive(a.page, 'DUP-505');
  await receive(b.page, 'DUP-505', { service: 'Lavado full' });
  await a.ctx.setOffline(false);
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });
  await b.ctx.setOffline(false);
  await expect(b.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });

  const db = pgAdmin();
  await db.connect();
  const v = await db.query(`select count(*)::int as n from vehicle where plate = 'DUP505' and tenant_id = $1`, [
    t.tenantId,
  ]);
  const o = await db.query(
    `select count(distinct vehicle_id)::int as vehicles, count(*)::int as orders from service_order o where o.tenant_id = $1`,
    [t.tenantId],
  );
  await db.end();
  expect(v.rows[0].n).toBe(1);
  expect(o.rows[0]).toEqual({ vehicles: 1, orders: 2 });
  await b.page.getByRole('navigation').getByRole('link', { name: 'Tablero' }).click();
  await expect(b.page.getByTestId('card-DUP505')).toHaveCount(2);
});

test('TV mode masks plates (RN-018)', async ({ browser }) => {
  const t = createTenant();
  await seedOperations(t);
  const a = await tablet(browser, t);
  await receive(a.page, 'TVM-404');
  await a.page.goto('/tv');
  await expect(a.page.getByTestId('tv-card')).toContainText('TV***4');
  await expect(a.page.getByText('TVM404')).toHaveCount(0);
});
