import { defineConfig } from 'vitest/config';

/** `bun run test:live`: one-time Checkout and refunds against Stripe test mode. Fails (never skips) without `STRIPE_TEST_SECRET_KEY`. */
export default defineConfig({
  cacheDir: './.cache/.vitest',
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.live.test.ts'],
    testTimeout: 60_000,
  },
});
