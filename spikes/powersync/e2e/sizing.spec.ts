// S6: initial sync time and local DB size with realistic data (pnpm seed:perf first).
import { test, expect } from '@playwright/test';

test('S6: initial sync of a branch device with 20k vehicles and 90 days of orders', async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(`/?tenant=a&branches=a1&device=s6${Date.now()}`);
  await expect(page.getByTestId('synced')).toHaveText('synced', { timeout: 240_000 });
  const syncMs = Date.now() - t0;

  const stats = await page.evaluate(async () => {
    async function dirSize(dir: FileSystemDirectoryHandle): Promise<number> {
      let total = 0;
      for await (const [, h] of dir.entries()) {
        total += h.kind === 'file' ? (await h.getFile()).size : await dirSize(h);
      }
      return total;
    }
    const opfsBytes = await dirSize(await navigator.storage.getDirectory());
    const { usage } = await navigator.storage.estimate();
    return { opfsBytes, usage };
  });
  const orders = await page.getByTestId('orders').locator('tr').count();
  console.log(JSON.stringify({ syncMs, ordersRendered: orders, opfsMB: +(stats.opfsBytes / 1e6).toFixed(1), usageMB: +((stats.usage ?? 0) / 1e6).toFixed(1) }));
  expect(orders).toBeGreaterThanOrEqual(5400);

  // Reload: cold start from the local DB, no re-download.
  const t1 = Date.now();
  await page.reload();
  await expect(page.getByTestId('orders').locator('tr').nth(5399)).toBeAttached({ timeout: 60_000 });
  console.log(JSON.stringify({ reloadToDataMs: Date.now() - t1 }));
  await ctx.close();
});
