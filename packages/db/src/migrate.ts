// Runs Drizzle migrations and the idempotent post-migrate SQL as the owner role.
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const test = process.argv.includes('--test');
const url = test
  ? (process.env.MIGRATOR_TEST_DATABASE_URL ??
    'postgres://lubriflow_migrator:lubriflow_migrator@127.0.0.1:54320/lubriflow_test')
  : (process.env.MIGRATOR_DATABASE_URL ?? 'postgres://lubriflow_migrator:lubriflow_migrator@127.0.0.1:54320/lubriflow');

const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  await migrate(drizzle(pool), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
  await pool.query(readFileSync(new URL('../sql/post-migrate.sql', import.meta.url), 'utf8'));
  console.log(`migrated ${test ? 'lubriflow_test' : 'lubriflow'}`);
} finally {
  await pool.end();
}
