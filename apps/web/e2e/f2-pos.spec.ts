import { expect, test } from '@playwright/test';
import {
  createTenant,
  ownerApi,
  pgAdmin,
  receive,
  seedOperations,
  tablet,
  type Tablet,
  type Tenant,
} from './fixtures.ts';

/** Binds a new terminal to the tablet's device and gives it a boleta series. */
async function bindTerminal(
  call: Awaited<ReturnType<typeof ownerApi>>,
  t: Tenant,
  tab: Tablet,
  name: string,
  code: string,
) {
  const term = await call<{ id: string }>('/api/admin/terminals', {
    branchId: t.branchId,
    name,
    deviceId: tab.deviceId,
  });
  await call('/api/admin/series', { terminalId: term.id, docType: 'boleta', code });
  return term.id;
}

const nav = (tab: Tablet, name: string) => tab.page.getByRole('navigation').getByRole('link', { name }).click();

async function openCash(tab: Tablet, float = '50') {
  await nav(tab, 'Cobrar');
  await tab.page.getByTestId('float').fill(float);
  await tab.page.getByTestId('open-session').click();
  await expect(tab.page.getByTestId('pos-source-counter')).toBeVisible();
}

async function counterBoleta(tab: Tablet) {
  await tab.page.getByTestId('pos-source-counter').click();
  await tab.page.getByTestId('product-Aceite 20W-50').click();
  await tab.page.getByTestId('complete-cash').click();
  await tab.page.getByTestId('emit').click();
  await expect(tab.page.getByTestId('doc-number')).toBeVisible();
}

test('AC-F2-01: a counter boleta is emitted offline and SUNAT accepts it after reconnecting', async ({ browser }) => {
  const t = createTenant();
  await seedOperations(t);
  const call = await ownerApi(t);
  const a = await tablet(browser, t);
  await bindTerminal(call, t, a, 'Caja 1', 'B001');
  await openCash(a);
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });

  await a.ctx.setOffline(true);
  await counterBoleta(a);
  await expect(a.page.getByTestId('doc-number')).toHaveText('B001-00000001');
  await expect(a.page.getByTestId('doc-status')).toHaveText('Pendiente de envío');

  await a.ctx.setOffline(false);
  await expect(a.page.getByTestId('doc-status')).toHaveText('Aceptado', { timeout: 40_000 });
});

test('AC-F2-02: two tablets emit boletas offline at the same time with their own series', async ({ browser }) => {
  test.setTimeout(180_000);
  const t = createTenant();
  await seedOperations(t);
  const call = await ownerApi(t);
  const a = await tablet(browser, t);
  const b = await tablet(browser, t);
  await bindTerminal(call, t, a, 'Caja A', 'B001');
  await bindTerminal(call, t, b, 'Caja B', 'B002');
  await openCash(a);
  await openCash(b);
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });
  await expect(b.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });

  await a.ctx.setOffline(true);
  await b.ctx.setOffline(true);
  await counterBoleta(a);
  await counterBoleta(b);
  await expect(a.page.getByTestId('doc-number')).toHaveText('B001-00000001');
  await expect(b.page.getByTestId('doc-number')).toHaveText('B002-00000001');
  await a.ctx.setOffline(false);
  await b.ctx.setOffline(false);

  await nav(a, 'Comprobantes');
  await nav(b, 'Comprobantes');
  await expect(a.page.getByTestId('doc-status-B001-1')).toHaveText('Aceptado', { timeout: 40_000 });
  await expect(b.page.getByTestId('doc-status-B002-1')).toHaveText('Aceptado', { timeout: 40_000 });
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });
  await expect(b.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });

  const db = pgAdmin();
  await db.connect();
  const r = await db.query(
    `select count(*) filter (where result = 'rejected')::int as rejected from command_log where tenant_id = $1`,
    [t.tenantId],
  );
  const d = await db.query(`select series, number from electronic_document where tenant_id = $1 order by series`, [
    t.tenantId,
  ]);
  await db.end();
  expect(r.rows[0].rejected).toBe(0);
  expect(d.rows).toEqual([
    { series: 'B001', number: 1 },
    { series: 'B002', number: 1 },
  ]);
});

test('AC-F2-04: closing the cash session needs connection and records the difference', async ({ browser }) => {
  const t = createTenant();
  await seedOperations(t);
  const call = await ownerApi(t);
  const a = await tablet(browser, t);
  await bindTerminal(call, t, a, 'Caja 1', 'B001');
  await openCash(a, '50');
  await counterBoleta(a); // S/ 30 in cash
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });

  await nav(a, 'Caja');
  await expect(a.page.getByTestId('expected-cash')).toContainText('80.00');
  await a.ctx.setOffline(true);
  await expect(a.page.getByTestId('cash-close')).toBeDisabled();
  await expect(a.page.getByTestId('close-blocked')).toBeVisible();
  await a.ctx.setOffline(false);
  await expect(a.page.getByTestId('cash-close')).toBeEnabled({ timeout: 20_000 });

  await a.page.getByTestId('counted-cash').fill('75');
  await a.page.getByTestId('cash-close').click();
  await expect(a.page.getByTestId('close-difference')).toContainText('5.00');
});

test('order flow: ready order is charged from the order page and becomes delivered', async ({ browser }) => {
  test.setTimeout(150_000);
  const t = createTenant();
  await seedOperations(t);
  const call = await ownerApi(t);
  const a = await tablet(browser, t);
  await bindTerminal(call, t, a, 'Caja 1', 'B001');
  await openCash(a);
  await receive(a.page, 'COB-101');
  await a.page.getByTestId('assign-bay').selectOption({ label: 'Rampa 1' });
  await a.page.getByTestId('assign-Luis Operario').click();
  await a.page.getByTestId('assign-save').click();
  await a.page.getByTestId('to-in_progress').click();
  await a.page.getByTestId('to-quality_check').click();
  await a.page.getByTestId('to-ready').click();
  await expect(a.page.getByTestId('order-status')).toHaveText('Listo');
  await a.page.getByTestId('charge').click();
  await expect(a.page.getByTestId('pos-lines')).toContainText('Cambio de aceite');
  await a.page.getByTestId('complete-cash').click();
  await a.page.getByTestId('emit').click();
  await expect(a.page.getByTestId('doc-number')).toHaveText('B001-00000001');
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0, { timeout: 30_000 });
  await nav(a, 'Órdenes');
  await a.page.getByText('COB101').first().click();
  await expect(a.page.getByTestId('order-status')).toHaveText('Entregado');
});
