import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1, // tests share one backend; keep them serial
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5174', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Engine-level signal only; S7 still needs real Safari iPad and Chrome Android.
    { name: 'webkit', use: { ...devices['iPad Pro 11'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
});
