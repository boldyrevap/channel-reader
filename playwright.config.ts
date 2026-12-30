import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3168';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL, channel: process.env.CHROME_CHANNEL },
  webServer: {
    command: 'node server/index.ts',
    url: baseURL,
    env: { PORT: '3168', DATABASE_URL: '', PGDATABASE: 'unused' },
  },
});
