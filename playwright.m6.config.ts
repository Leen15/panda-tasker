import { defineConfig, devices } from '@playwright/test';
import { authHeaders } from './tests/e2e/auth-fixture.js';
export default defineConfig({
  testDir: './tests/e2e',
  globalTeardown: './tests/e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}`,
    locale: 'en-GB',
    extraHTTPHeaders: await authHeaders(),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'm6-desktop',
      testMatch: '**/multi-user.e2e.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1512, height: 1100 } },
    },
    {
      name: 'm6-mobile',
      testMatch: '**/mobile.e2e.ts',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' },
    },
  ],
  webServer: {
    command: `PORT=${process.env.PT_E2E_PORT ?? '4300'} node --import ./dev-loader.mjs scripts/e2e-server.ts`,
    url: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
