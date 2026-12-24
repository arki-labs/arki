import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // `@arki/offline` (the account-switch test) ships `.tsx` source compiled with `jsx: preserve`.
  plugins: [react()],
  test: {
    globals: true,
    environment: 'node',
    // The account-switch test replaces `idb-keyval` for the offline queue; a mock only reaches code Vitest transforms itself.
    server: { deps: { inline: [/@arki\/offline/] } },
    include: ['src/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
