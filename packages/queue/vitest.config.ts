import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Most suites boot an in-memory PGlite (about 2 s of CPU cold) and pg-boss on it, in a hook or in
    // the test. On a busy 2-core CI runner that alone passed the 5 s and 10 s defaults.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
