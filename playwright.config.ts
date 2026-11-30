import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  // Resume search API takes 5–10 s per call; each test runs several searches.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1, // searches spend nothing, but keep load on staging low
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL:
      process.env.BASE_URL ??
      'https://minotaurstgats-b9hrcxayg0c0hdcv.eastus-01.azurewebsites.net',
    // Created once with `npm run auth` (log in manually, then close the window).
    storageState: '.auth/user.json',
    viewport: { width: 1600, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } } }],
});
