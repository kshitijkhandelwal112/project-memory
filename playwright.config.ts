import { defineConfig } from '@playwright/test'

// Tests the finished build, exactly as "npm start" serves it.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    actionTimeout: 10_000, baseURL: 'http://localhost:5173', viewport: { width: 1360, height: 900 }, trace: 'retain-on-failure',
    // Set this to use a browser that is already installed instead of Playwright's own.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  webServer: { command: 'npm start', url: 'http://localhost:5173', timeout: 120_000, reuseExistingServer: false },
})
