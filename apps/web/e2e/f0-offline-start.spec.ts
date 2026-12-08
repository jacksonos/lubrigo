import { expect, test } from '@playwright/test';
import { createTenant, tablet } from './fixtures.ts';

// Needs the production build (service worker): E2E_BASE_URL=http://localhost:4173.
test.skip(!process.env.E2E_BASE_URL?.includes('4173'), 'runs against vite preview only');

test('H5: the installed PWA opens and shows local data with no network', async ({ browser }) => {
  const t = createTenant();
  const a = await tablet(browser, t);
  await expect(a.page.getByText('Hola, Dueña')).toBeVisible();
  await a.page.waitForFunction(async () => !!(await navigator.serviceWorker?.ready)?.active);
  await a.page.reload(); // let the service worker control the page
  await expect(a.page.getByTestId('connection')).toHaveText('En línea');

  await a.ctx.setOffline(true);
  await a.page.reload();
  await expect(a.page.getByText('Hola, Dueña')).toBeVisible();
  await expect(a.page.getByTestId('connection')).toHaveText('Sin conexión');
  await a.page.getByRole('navigation').getByRole('link', { name: 'Operarios' }).click();
  await expect(a.page.getByRole('heading', { name: 'Operarios' })).toBeVisible();
});
