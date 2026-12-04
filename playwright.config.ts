import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end test of a technician's day on the web build, in demo mode.
 * Build first: `npx expo export --platform web`, then `npm run e2e`.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:8081',
    ...devices['iPhone 13'],
    browserName: 'chromium',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/serve-web.mjs',
    url: 'http://localhost:8081',
    reuseExistingServer: !process.env.CI,
  },
});
