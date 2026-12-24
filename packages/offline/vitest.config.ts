import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';

/**
 * Suites that test what the browser itself guarantees: IndexedDB transactions, localStorage and Web Locks shared by
 * every tab. They run in real Chromium, on the real `idb-keyval`, never on an in-memory stand-in.
 */
const BROWSER_SUITES = [
  '__tests__/mutations/storage.test.ts',
  '__tests__/mutations/queue.test.ts',
  '__tests__/mutations/replay.test.ts',
  '__tests__/mutations/dead-letter.test.ts',
  '__tests__/mutations/telemetry.test.ts',
  '__tests__/query/PersistedQueryClientProvider.test.tsx',
  '__tests__/preset/createOfflineRuntime.test.tsx',
];

export default defineConfig({
  plugins: [react()],
  cacheDir: './.cache/.vitest',
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
            '__tests__/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
          ],
          exclude: BROWSER_SUITES,
          typecheck: {
            enabled: true,
            include: ['__tests__/**/*.test-d.{ts,tsx}'],
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'chromium',
          include: BROWSER_SUITES,
          // The real oRPC server the mutation tests send to; its URL reaches the browser through `inject`.
          globalSetup: ['__tests__/support/global-setup.ts'],
          // One origin, one IndexedDB: files that clear it between tests must not run side by side.
          fileParallelism: false,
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
