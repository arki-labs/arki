import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

import sharedConfig from '@arki/vitest-config';

export default defineConfig({
  ...sharedConfig,
  plugins: [react()],
  test: {
    ...sharedConfig.test,
    environment: 'jsdom',
    setupFiles: [...(sharedConfig.test?.setupFiles ?? []), './src/__tests__/jsdom-resize-observer.ts'],
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
  },
});
