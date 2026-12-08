import { defineConfig, devices } from '@playwright/test';

// Prereqs: pnpm infra:up, pnpm db:migrate, pnpm dev:api and either `pnpm dev:web` (5173)
// or `pnpm --filter @lubriflow/web build && preview` (4173, with service worker): E2E_BASE_URL.
export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
