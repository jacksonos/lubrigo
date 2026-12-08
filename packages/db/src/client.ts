// Runtime database access. Every tenant-scoped query runs inside withTenant(), which sets
// app.tenant_id for the transaction so RLS applies (multitenancy-security).
import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema/index.ts';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// Return bigint/numeric as JS numbers where safe (cents and counts).
pg.types.setTypeParser(20, (v) => Number(v));

export function createDb(connectionString: string, max = 10) {
  const pool = new pg.Pool({ connectionString, max });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

export async function withTenant<T>(db: Db, tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sqlSetTenant(tenantId));
    return fn(tx);
  });
}

import { sql } from 'drizzle-orm';
export function sqlSetTenant(tenantId: string) {
  return sql`select set_config('app.tenant_id', ${tenantId}, true)`;
}
