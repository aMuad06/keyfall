import { defineConfig } from '@playwright/test'

/**
 * End-to-end and integration tests against the real Electron app.
 *   npm run build && npx playwright test                 built app (out/)
 *   KEYFALL_APP=/Applications/Keyfall.app npx playwright test   the packaged app
 * Real-time MIDI timing: one test at a time.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'e2e', testIgnore: /perf\.long\.spec\.ts/ },
    { name: 'long', testMatch: /perf\.long\.spec\.ts/, timeout: 45 * 60_000 },
  ],
})
