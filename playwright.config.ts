import { defineConfig, devices } from '@playwright/test';

const ENV_FILE = '.env.localstack.local';
const APP_URL = 'http://127.0.0.1:5180';

try {
  process.loadEnvFile(ENV_FILE);
} catch {
  throw new Error(`Missing ${ENV_FILE}. Start the local stack first: npm run local:start`);
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/support/globalSetup.ts',
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev:local',
    url: APP_URL,
    reuseExistingServer: !process.env.CI,
  },
});
