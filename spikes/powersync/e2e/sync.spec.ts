// Answers spike questions S1-S5 (docs/roadmap/f0-plan.md, stage 0).
// Prereqs: pnpm infra:up, pnpm api, pnpm web.
import { test, expect, type Browser, type Page, type BrowserContext } from '@playwright/test';
import postgres from 'postgres';

const sql = postgres('postgres://postgres:postgres@127.0.0.1:55432/lubriflow_spike', { max: 2 });
test.afterAll(() => sql.end());

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('');
const plate = () => `${letters()}${Math.floor(100 + Math.random() * 900)}`;

type Tablet = { ctx: BrowserContext; page: Page };

async function tablet(browser: Browser, query: string): Promise<Tablet> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[${query}] pageerror`, e.message));
  if (process.env.SPIKE_CONSOLE) page.on('console', (m) => console.log(`[${query.split('device=')[1]}] ${m.type()}: ${m.text().slice(0, 240)}`));
  await page.goto(`/?${query}${process.env.SPIKE_MULTITAB === '0' ? '&multitab=0' : ''}`);
  await expect(page.getByTestId('synced')).toHaveText('synced');
  return { ctx, page };
}

async function setOffline(t: Tablet, offline: boolean) {
  await t.ctx.setOffline(offline);
}

async function create(t: Tablet, p: string) {
  await t.page.getByTestId('plate').fill(p);
  await t.page.getByTestId('create').click();
  await expect(t.page.getByTestId(`order-${p}`)).toBeVisible();
}

const status = (t: Tablet, p: string) => t.page.getByTestId(`status-${p}`);
const pending = (t: Tablet) => t.page.getByTestId('pending');

test('S1: order created offline on A reaches B and Postgres once, after reconnect', async ({ browser }) => {
  const id = `s1${Date.now()}`;
  const a = await tablet(browser, `tenant=a&branches=a1&device=${id}A`);
  const b = await tablet(browser, `tenant=a&branches=a1&device=${id}B`);
  const p = plate();

  await setOffline(a, true);
  await create(a, p);
  await expect(pending(a)).not.toHaveText('0');
  await b.page.waitForTimeout(2_000);
  await expect(b.page.getByTestId(`order-${p}`)).toHaveCount(0);

  await setOffline(a, false);
  await expect(pending(a)).toHaveText('0');
  await expect(b.page.getByTestId(`order-${p}`)).toBeVisible();
  await expect(status(b, p)).toHaveText('queued');

  const rows = await sql`select count(*)::int as n from service_order where plate = ${p}`;
  expect(rows[0].n).toBe(1);
  await a.ctx.close(); await b.ctx.close();
});

test('S2+S5: pending local change is not overwritten; conflict is rejected and reverted', async ({ browser }) => {
  const id = `s2${Date.now()}`;
  const a = await tablet(browser, `tenant=a&branches=a1&device=${id}A`);
  const b = await tablet(browser, `tenant=a&branches=a1&device=${id}B`);
  const p = plate();
  await create(a, p);
  await expect(pending(a)).toHaveText('0');
  await expect(b.page.getByTestId(`order-${p}`)).toBeVisible();

  // A (offline) starts the work; B (online) cancels the same order first.
  await setOffline(a, true);
  await a.page.getByTestId(`to-in_progress-${p}`).click();
  await expect(status(a, p)).toHaveText('in_progress');
  await b.page.getByTestId(`to-cancelled-${p}`).click();
  await expect(pending(b)).toHaveText('0');

  // While offline A keeps its optimistic state (no server data leaks over it).
  await a.page.waitForTimeout(2_000);
  await expect(status(a, p)).toHaveText('in_progress');

  // Reconnect: server rejects A's stale command, A converges to the server state.
  await setOffline(a, false);
  await expect(pending(a)).toHaveText('0');
  await expect(status(a, p)).toHaveText('cancelled');
  await expect(a.page.getByTestId('rejected-STALE_STATE')).toBeVisible();

  const [row] = await sql`select status from service_order where plate = ${p}`;
  expect(row.status).toBe('cancelled');
  await a.ctx.close(); await b.ctx.close();
});

test('S2b: a pending local change holds back remote changes to other rows while offline-queued', async ({ browser }) => {
  // Documents PowerSync behaviour: no checkpoint is applied while the upload queue is non-empty.
  const id = `s2b${Date.now()}`;
  const a = await tablet(browser, `tenant=a&branches=a1&device=${id}A`);
  const b = await tablet(browser, `tenant=a&branches=a1&device=${id}B`);
  const p1 = plate(); const p2 = plate();
  await create(b, p1);
  await expect(a.page.getByTestId(`order-${p1}`)).toBeVisible();

  // Block only A's uploads (API), keep its download stream alive.
  await a.ctx.route('http://localhost:18787/commands', (r) => r.abort());
  await create(a, p2);
  await b.page.getByTestId(`to-in_progress-${p1}`).click();
  await expect(pending(b)).toHaveText('0');
  await a.page.waitForTimeout(3_000);
  const heldBack = (await status(a, p1).textContent()) === 'queued';
  console.log(`S2b: remote change held back while upload pending = ${heldBack}`);

  await a.ctx.unroute('http://localhost:18787/commands');
  await expect(pending(a)).toHaveText('0');
  await expect(status(a, p1)).toHaveText('in_progress');
  await a.ctx.close(); await b.ctx.close();
});

test('S3: 100 offline commands converge with no orphans or duplicates', async ({ browser }) => {
  test.setTimeout(180_000);
  const id = `s3${Date.now()}`;
  const a = await tablet(browser, `tenant=a&branches=a2&device=${id}A`);
  const plates = Array.from({ length: 50 }, plate);

  await setOffline(a, true);
  for (const p of plates) await create(a, p);
  for (const p of plates) await a.page.getByTestId(`to-in_progress-${p}`).click();
  await expect(a.page.getByTestId('pending-cmds')).toHaveText('100');
  // Each command queues 2 CRUD ops: the command row and its optimistic projection.
  await expect(pending(a)).toHaveText('200');
  const t0 = Date.now();

  await setOffline(a, false);
  await expect(pending(a)).toHaveText('0', { timeout: 60_000 });
  console.log(`S3: 100 commands uploaded in ${Date.now() - t0} ms`);
  await expect(a.page.getByTestId('pending-cmds')).toHaveText('0');
  for (const p of plates) await expect(status(a, p)).toHaveText('in_progress');

  const rows = await sql`
    select plate, status from service_order where plate in ${sql(plates)}`;
  expect(rows).toHaveLength(50);
  expect(rows.every((r) => r.status === 'in_progress')).toBe(true);
  const local = await a.page.evaluate(() => document.querySelectorAll('[data-testid^="order-"]').length);
  const [srv] = await sql`select count(*)::int as n from service_order
    where branch_id = '0193a000-0000-7000-8000-0000000000a2'`;
  expect(local).toBe(srv.n);
  await a.ctx.close();
});

test('S4: tenants and branches are isolated in sync', async ({ browser }) => {
  const id = `s4${Date.now()}`;
  const a1 = await tablet(browser, `tenant=a&branches=a1&device=${id}A1`);
  const p = plate();
  await create(a1, p);
  await expect(pending(a1)).toHaveText('0');

  const otherTenant = await tablet(browser, `tenant=b&branches=b1&device=${id}B1`);
  const otherBranch = await tablet(browser, `tenant=a&branches=a2&device=${id}A2`);
  // A token that claims tenant b but branch a1 must still receive nothing of tenant a.
  const forged = await tablet(browser, `tenant=b&branches=a1&device=${id}X`);
  await otherTenant.page.waitForTimeout(2_000);

  await expect(otherTenant.page.getByTestId(`order-${p}`)).toHaveCount(0);
  await expect(otherBranch.page.getByTestId(`order-${p}`)).toHaveCount(0);
  await expect(forged.page.getByTestId(`order-${p}`)).toHaveCount(0);
  const tenantBRows = await otherTenant.page.evaluate(
    () => document.querySelectorAll('[data-testid^="order-"]').length,
  );
  expect(tenantBRows).toBe(0);
  for (const t of [a1, otherTenant, otherBranch, forged]) await t.ctx.close();
});

test('S5b: same plate created offline on two tablets: one applied, one rejected and removed', async ({ browser }) => {
  const id = `s5${Date.now()}`;
  const a = await tablet(browser, `tenant=a&branches=a1&device=${id}A`);
  const b = await tablet(browser, `tenant=a&branches=a1&device=${id}B`);
  const p = plate();
  await setOffline(a, true); await setOffline(b, true);
  await create(a, p); await create(b, p);

  await setOffline(a, false);
  await expect(pending(a)).toHaveText('0');
  await setOffline(b, false);
  await expect(pending(b)).toHaveText('0');

  await expect(b.page.getByTestId('rejected-DUPLICATE_OPEN_ORDER')).toBeVisible();
  await expect(b.page.getByTestId(`order-${p}`)).toHaveCount(1); // A's order, synced down
  const rows = await sql`select count(*)::int as n from service_order where plate = ${p}`;
  expect(rows[0].n).toBe(1);
  await a.ctx.close(); await b.ctx.close();
});
