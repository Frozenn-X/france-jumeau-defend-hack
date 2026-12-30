import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [{
    command: 'node scripts/start-ci-api.mjs',
    url: 'http://127.0.0.1:4301/api/ready',
    reuseExistingServer: false,
    timeout: 30_000,
  }, {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    env: { CI_API_PORT: '4301' },
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: false,
    timeout: 30_000,
  }],
});
