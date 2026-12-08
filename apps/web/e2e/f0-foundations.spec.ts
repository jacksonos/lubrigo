import { expect, test } from '@playwright/test';
import { createTenant, ownerApi, pgAdmin, relogin, tablet } from './fixtures.ts';

test('AC-F0-01 (foundation): a command made offline on A reaches B and Postgres once', async ({ browser }) => {
  const t = createTenant();
  const a = await tablet(browser, t);
  const b = await tablet(browser, t);

  const db = pgAdmin();
  await db.connect();
  const { rows } = await db.query(
    `insert into alert (id, tenant_id, branch_id, kind, message) values (gen_random_uuid(), $1, $2, 'test', 'E2E alerta') returning id`,
    [t.tenantId, t.branchId],
  );
  const alertId = rows[0].id as string;
  await expect(a.page.getByTestId('alerts')).toContainText('E2E alerta');
  await expect(b.page.getByTestId('alerts')).toContainText('E2E alerta');

  await a.ctx.setOffline(true);
  await a.page.getByRole('button', { name: 'Resolver' }).click();
  await expect(a.page.getByTestId('pending-commands')).toBeVisible();
  await expect(a.page.getByTestId('alerts')).toHaveCount(0); // optimistic
  await b.page.waitForTimeout(2000);
  await expect(b.page.getByTestId('alerts')).toContainText('E2E alerta'); // not yet

  await a.ctx.setOffline(false);
  await expect(a.page.getByTestId('pending-commands')).toHaveCount(0);
  await expect(b.page.getByTestId('alerts')).toHaveCount(0);
  const r = await db.query(`select count(*)::int as n from command_log where payload->>'alertId' = $1`, [alertId]);
  expect(r.rows[0].n).toBe(1);
  await db.end();
});

test('AC-F0-06: operator identifies by PIN offline and gets locked after N failures', async ({ browser }) => {
  const t = createTenant();
  const call = await ownerApi(t);
  await call('/api/admin/collaborators', { fullName: 'Pedro Operario', pin: '2468' });
  await call('/api/admin/settings', { pinMaxAttempts: 3 }, 'PUT');

  const a = await tablet(browser, t);
  await call(`/api/admin/devices/${a.deviceId}`, { kind: 'shared', branchId: t.branchId }, 'PUT');
  await relogin(a, t); // device mode is read at login
  await expect(a.page.getByTestId('identify')).toBeVisible();

  await a.ctx.setOffline(true);
  const enter = async (pin: string) => {
    for (const d of pin) await a.page.getByTestId(`pin-${d}`).click();
    await a.page.getByTestId('pin-ok').click();
  };
  await a.page.getByTestId('identify').click();
  await a.page.getByTestId('operator-Pedro Operario').click();
  await enter('1111');
  await expect(a.page.getByRole('alert')).toContainText('Intentos restantes: 2');
  await enter('1111');
  await enter('1111');
  await expect(a.page.getByRole('alert')).toContainText('Bloqueado');
  await enter('2468'); // right PIN still refused while locked
  await expect(a.page.getByRole('alert')).toContainText('Bloqueado');

  // Unlock by clearing the lock (simulates time passing) and identify correctly, still offline.
  await a.page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('lf.pinlock.'))
      .forEach((k) => localStorage.removeItem(k)),
  );
  await enter('2468');
  await expect(a.page.getByTestId('operator-badge')).toContainText('Pedro Operario');
});
