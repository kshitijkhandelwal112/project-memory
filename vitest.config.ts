import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      // Pure logic: no server needed.
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      // Security and workflow tests against a running Supabase-compatible backend.
      { test: { name: 'db', include: ['tests/db/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000, fileParallelism: false } },
    ],
  },
})
