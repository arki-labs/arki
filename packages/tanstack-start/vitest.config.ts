import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import { pwaCommands } from './src/pwa/__fixtures__/commands.js';

const BROWSER_TESTS = ['src/**/*.browser.test.ts'];

export default defineConfig({
  cacheDir: './.cache/.vitest',
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
          exclude: BROWSER_TESTS,
          // Type-level tests: `*.test-d.ts` files, checked by tsc through vitest.
          typecheck: { enabled: true, include: ['src/**/*.test-d.ts'] },
        },
      },
      {
        extends: true,
        test: {
          name: 'chromium',
          include: BROWSER_TESTS,
          // A real Vite dev server (with the PWA plugin) that serves the pages the commands open.
          globalSetup: ['./src/pwa/__fixtures__/global-setup.ts'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
            commands: pwaCommands,
          },
        },
      },
    ],
  },
});
