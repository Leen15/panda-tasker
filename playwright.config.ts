import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.ts',
  testIgnore: ['**/multi-user.e2e.ts', '**/mobile.e2e.ts'],
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}`,
    locale: 'en-GB',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1512, height: 1100 } },
    },
  ],
  webServer: {
    command: `PORT=${process.env.PT_E2E_PORT ?? '4300'} npm run start:dev`,
    url: `http://127.0.0.1:${process.env.PT_E2E_PORT ?? '4300'}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
