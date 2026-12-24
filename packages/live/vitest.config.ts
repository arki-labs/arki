import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

/**
 * Suites that need what only a browser has. The account-switch test queues a write in `@arki/offline`, which keeps
 * its queue in IndexedDB, so it runs in real Chromium. Its Postgres, hub and procedures run in this process
 * (`session.server.ts`, the project's `globalSetup`), and the page reaches them over HTTP.
 */
const BROWSER_SUITES = ['src/tests/session.pg.test.ts'];

export default defineConfig({
  // `@arki/offline` ships `.tsx` source compiled with `jsx: preserve`.
  plugins: [react()],
  test: {
    globals: true,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          exclude: BROWSER_SUITES,
        },
      },
      {
        extends: true,
        test: {
          name: 'chromium',
          include: BROWSER_SUITES,
          globalSetup: ['src/tests/session.server.ts'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
