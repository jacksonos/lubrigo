// Platform CLI: creates a tenant with its first branch and OWN user (RN-040).
// Usage: pnpm --filter @lubriflow/api tenant:create --ruc 20123456789 --name "Lubricentro X" \
//          --owner-email dueno@x.pe --owner-name "Ana" --owner-password "********" [--branch "Principal"]
import { parseArgs } from 'node:util';
import { createDb, schema, withTenant } from '@lubriflow/db';
import { isValidRuc, uuidv7 } from '@lubriflow/domain';
import { hashSecret } from '../src/auth/passwords.ts';
import { config } from '../src/config.ts';

const { values: a } = parseArgs({
  options: {
    ruc: { type: 'string' },
    name: { type: 'string' },
    'owner-email': { type: 'string' },
    'owner-name': { type: 'string' },
    'owner-password': { type: 'string' },
    branch: { type: 'string', default: 'Principal' },
    'max-branches': { type: 'string', default: '3' },
    'database-url': { type: 'string' },
  },
});
for (const k of ['ruc', 'name', 'owner-email', 'owner-name', 'owner-password'] as const) {
  if (!a[k]) throw new Error(`--${k} is required`);
}
if (!isValidRuc(a.ruc!)) throw new Error('invalid RUC');
if (a['owner-password']!.length < 10) throw new Error('password must have at least 10 characters');

const { db, pool } = createDb(a['database-url'] ?? config.databaseUrl, 1);
const tenantId = uuidv7();
const branchId = uuidv7();
const userId = uuidv7();
try {
  await withTenant(db, tenantId, async (tx) => {
    await tx
      .insert(schema.tenant)
      .values({ id: tenantId, ruc: a.ruc!, legalName: a.name!, maxBranches: Number(a['max-branches']) });
    await tx.insert(schema.branch).values({ id: branchId, tenantId, name: a.branch! });
    await tx.insert(schema.appUser).values({
      id: userId,
      tenantId,
      email: a['owner-email']!.toLowerCase(),
      fullName: a['owner-name']!,
      passwordHash: await hashSecret(a['owner-password']!),
    });
    await tx.insert(schema.userBranchRole).values({ id: uuidv7(), tenantId, userId, branchId, role: 'OWN' });
  });
  console.log(JSON.stringify({ tenantId, branchId, userId }));
} finally {
  await pool.end();
}
