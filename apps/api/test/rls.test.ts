import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { withTenant } from '@lubriflow/db';
import { MIGRATOR_TEST_URL, createTenant, setupApp, truncateAll } from './helpers.ts';

const { deps, close } = setupApp();
beforeAll(truncateAll);
afterAll(close);

describe('tenant isolation (AC-F0-03)', () => {
  it('every table with tenant_id has forced RLS and a tenant_isolation policy', async () => {
    const c = new pg.Client({ connectionString: MIGRATOR_TEST_URL });
    await c.connect();
    const { rows } = await c.query<{ relname: string; rls: boolean; force: boolean; policy: boolean }>(`
      select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as force,
             exists (select 1 from pg_policies p where p.tablename = c.relname and p.policyname = 'tenant_isolation') as policy
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and (exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
             or c.relname = 'tenant')`);
    await c.end();
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((r) => !r.rls || !r.force || !r.policy).map((r) => r.relname)).toEqual([]);
  });

  it('the runtime role cannot bypass RLS', async () => {
    const { rows } = await deps.db.execute<{ rolbypassrls: boolean }>(
      sql`select rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(rows[0]?.rolbypassrls).toBe(false);
  });

  it('a tenant never sees rows of another tenant', async () => {
    const a = await createTenant(deps.db);
    const b = await createTenant(deps.db);
    const seenByA = await withTenant(deps.db, a.tenantId, async (tx) =>
      (await tx.execute<{ id: string }>(sql`select id from branch`)).rows.map((r) => r.id),
    );
    expect(seenByA).toContain(a.branchId);
    expect(seenByA).not.toContain(b.branchId);
    const none = (await deps.db.execute(sql`select id from branch`)).rows;
    expect(none).toHaveLength(0); // no tenant set, no rows
  });

  it('writing a row for another tenant is refused by the policy', async () => {
    const a = await createTenant(deps.db);
    const b = await createTenant(deps.db);
    await expect(
      withTenant(deps.db, a.tenantId, (tx) =>
        tx.execute(
          sql`insert into bay (id, tenant_id, branch_id, name) values (gen_random_uuid(), ${b.tenantId}, ${b.branchId}, 'x')`,
        ),
      ),
    ).rejects.toThrow();
  });
});
