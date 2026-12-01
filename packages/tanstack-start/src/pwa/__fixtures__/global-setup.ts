import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';
import { createServer } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const PACKAGE_ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/**
 * Starts a plain Vite dev server for the fixture pages, with the real PWA plugin so `virtual:pwa-register`
 * resolves as it does in an app. It is separate from Vitest's own server on purpose: Vitest's browser
 * plugin rewrites every module it serves to run under its test runner, which a fixture page does not have.
 */
export default async function setup(project: TestProject) {
  const server = await createServer({
    configFile: false,
    root: PACKAGE_ROOT,
    cacheDir: './.cache/.vite-fixtures',
    logLevel: 'error',
    plugins: [VitePWA({ injectRegister: false })],
    server: { port: 0, host: '127.0.0.1' },
  });
  await server.listen();
  const origin = server.resolvedUrls?.local[0];
  if (origin === undefined) throw new Error('The fixture dev server did not report a URL.');
  project.provide('fixtureServerOrigin', origin);
  return async () => {
    await server.close();
  };
}

declare module 'vitest' {
  // Module augmentation can only extend an interface.
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface ProvidedContext {
    fixtureServerOrigin: string;
  }
}
