import { defineConfig } from '@playwright/test'
import { key, url } from './tests/db/helpers'

// Needs a running local backend: `npm run backend` or `npx supabase start`.
const env = { WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { actionTimeout: 15_000, baseURL: 'http://127.0.0.1:8787', viewport: { width: 1360, height: 900 }, trace: 'retain-on-failure',
    // Set this to use a browser that is already installed instead of Playwright's own.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    permissions: ['clipboard-read', 'clipboard-write'] },
  webServer: [
    { command: 'node tests/e2e/ai-stub.mjs', url: 'http://127.0.0.1:4010', reuseExistingServer: false },
    {
      command: `npx vite build && npx wrangler dev -c tests/e2e/wrangler.jsonc --port 8787 --var SUPABASE_URL:${url} --var SUPABASE_PUBLISHABLE_KEY:${key}`,
      url: 'http://127.0.0.1:8787/api/status', env, timeout: 120_000, reuseExistingServer: false,
    },
  ],
})
