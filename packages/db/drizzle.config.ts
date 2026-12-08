import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: {
    url:
      process.env.MIGRATOR_DATABASE_URL ?? 'postgres://lubriflow_migrator:lubriflow_migrator@127.0.0.1:54320/lubriflow',
  },
});
