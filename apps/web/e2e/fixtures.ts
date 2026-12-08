import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import pg from 'pg';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const API = process.env.E2E_API_URL ?? 'http://localhost:8787';
export const pgAdmin = () =>
  new pg.Client({ connectionString: 'postgres://postgres:postgres@127.0.0.1:54320/lubriflow' });

function validRuc(): string {
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const body = `20${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 10)}${Math.floor(Math.random() * 10)}`;
  const sum = w.reduce((s, x, i) => s + x * Number(body[i]), 0);
  const r = 11 - (sum % 11);
  return body + String(r === 10 ? 0 : r === 11 ? 1 : r);
}

export type Tenant = { tenantId: string; branchId: string; userId: string; email: string; password: string };

export function createTenant(): Tenant {
  const email = `owner-${Date.now()}-${Math.floor(Math.random() * 1e6)}@e2e.pe`;
  const password = 'e2e-password-123';
  const out = execFileSync(
    'node',
    [
      'apps/api/scripts/tenant-create.ts',
      '--ruc',
      validRuc(),
      '--name',
      'E2E Lubricentro',
      '--owner-email',
      email,
      '--owner-name',
      'Dueña E2E',
      '--owner-password',
      password,
      '--branch',
      'Central',
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );
  return { ...(JSON.parse(out.trim().split('\n').pop()!) as Omit<Tenant, 'email' | 'password'>), email, password };
}

/** Calls the API as the owner (used to seed data quickly). */
export async function ownerApi(t: Tenant) {
  const res = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: t.email, password: t.password, deviceId: crypto.randomUUID(), deviceName: 'seed' }),
  });
  const { accessToken } = (await res.json()) as { accessToken: string };
  return async <T = unknown>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> => {
    const r = await fetch(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'x-branch-id': t.branchId,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
    return (await r.json()) as T;
  };
}

export type Tablet = { ctx: BrowserContext; page: Page; deviceId: string };

export async function tablet(
  browser: Browser,
  t: Tenant,
  creds?: { email: string; password: string },
): Promise<Tablet> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto('/login');
  await page.getByTestId('email').fill(creds?.email ?? t.email);
  await page.getByTestId('password').fill(creds?.password ?? t.password);
  await page.getByTestId('login').click();
  await expect(page.getByTestId('connection')).toHaveText('En línea');
  const deviceId = await page.evaluate(() => localStorage.getItem('lf.deviceId')!);
  return { ctx, page, deviceId };
}

export async function relogin(tab: Tablet, t: Tenant) {
  await tab.page.getByTestId('logout').click();
  await tab.page.getByTestId('email').fill(t.email);
  await tab.page.getByTestId('password').fill(t.password);
  await tab.page.getByTestId('login').click();
  await expect(tab.page.getByTestId('connection')).toHaveText('En línea');
}

/** Catalog for operations tests: a lube service and a wash service priced for cars, a bay and an operator. */
export async function seedOperations(t: Tenant) {
  const call = await ownerApi(t);
  const svc = await call<{ id: string }>('/api/catalog/services', {
    name: 'Cambio de aceite',
    line: 'lube',
    standardMinutes: 30,
    intervalKm: 5000,
  });
  await call(
    `/api/catalog/services/${svc.id}/prices`,
    { branchId: t.branchId, prices: [{ vehicleType: 'car', priceCents: 12000 }] },
    'PUT',
  );
  const wash = await call<{ id: string }>('/api/catalog/services', {
    name: 'Lavado full',
    line: 'wash',
    standardMinutes: 40,
  });
  await call(
    `/api/catalog/services/${wash.id}/prices`,
    { branchId: t.branchId, prices: [{ vehicleType: 'car', priceCents: 3000 }] },
    'PUT',
  );
  const oil = await call<{ id: string }>('/api/catalog/products', {
    name: 'Aceite 20W-50',
    category: 'oil',
    baseUnit: 'L',
    fractionable: true,
  });
  await call(`/api/catalog/products/${oil.id}/price`, { branchId: t.branchId, priceCents: 3000 }, 'PUT');
  await call('/api/admin/bays', { branchId: t.branchId, name: 'Rampa 1', kind: 'lube' });
  await call('/api/admin/collaborators', { fullName: 'Luis Operario', pin: '1357' });
  return { call, serviceId: svc.id, washId: wash.id, oilId: oil.id };
}

/** Runs the reception wizard for a new car with a DNI customer and the first service. */
export async function receive(page: Page, plate: string, opts: { service?: string; km?: string } = {}) {
  await page.getByRole('navigation').getByRole('link', { name: 'Recepción' }).click();
  await page.getByTestId('plate').fill(plate);
  await page.getByTestId('vehicle-type').selectOption('car');
  await page.getByTestId('doc-number').fill('45678912');
  await page.getByTestId('customer-name').fill('Rosa Cliente');
  await page.getByTestId('customer-phone').fill('987654321');
  await page.getByTestId('next').click();
  await page.getByTestId(`sellable-${opts.service ?? 'Cambio de aceite'}`).click();
  await page.getByTestId('next').click();
  await page.getByTestId('km').fill(opts.km ?? '42000');
  await page.getByTestId('next').click();
  await page.getByTestId('create-order').click();
  await expect(page.getByTestId('order-plate')).toHaveText(plate.replace('-', ''));
  const url = await page.getByTestId('tracking-url').inputValue();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
  return url;
}
