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
