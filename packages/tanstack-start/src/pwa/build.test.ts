import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { nitro } from 'nitro/vite';
import { createBuilder } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPwaPlugin } from './index.js';

/**
 * Builds a real Vite + Nitro app with `createPwaPlugin` and serves it, so the test sees what a
 * browser sees. Regression: Nitro recorded the service worker's size in its public-asset table
 * before the final service worker was written, so production sent a cut-off script
 * ("ServiceWorker script evaluation failed") and no service worker ever installed.
 */

// Inside the package so the fixture resolves `nitro` and `vite` from its node_modules.
const cacheDir = path.resolve(import.meta.dirname, '../../.cache');

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() =>
        address !== null && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port')),
      );
    });
  });

async function waitForServer(url: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const ready = await fetch(url).then(
      () => true,
      () => false,
    );
    if (ready) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`server at ${url} did not start`);
}

describe('createPwaPlugin in a Nitro build', () => {
  let root = '';
  let server: ChildProcess | undefined;
  let origin = '';

  beforeAll(async () => {
    await mkdir(cacheDir, { recursive: true });
    root = await mkdtemp(path.join(cacheDir, 'pwa-build-'));
    await mkdir(path.join(root, 'src'), { recursive: true });
    await mkdir(path.join(root, 'public/fonts'), { recursive: true });
    await writeFile(path.join(root, 'index.html'), '<!doctype html><script type="module" src="/src/main.js"></script>');
    await writeFile(path.join(root, 'src/main.js'), 'document.title = "pwa fixture";\n');
    await writeFile(
      path.join(root, 'src/service-worker.js'),
      'const precache = self.__WB_MANIFEST;\nself.addEventListener("install", () => precache.length);\n',
    );
    // A file only Nitro copies into `.output/public` (after the client build): its precache entry
    // makes the final service worker larger than any one written before that copy.
    await writeFile(path.join(root, 'public/fonts/body.woff2'), 'font bytes');

    // Workbox resolves `globDirectory: '.output/public'` against the working directory; apps
    // build from their own folder, so the fixture does too.
    const packageDir = process.cwd();
    process.chdir(root);
    try {
      const builder = await createBuilder({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [nitro(), ...createPwaPlugin({ filename: 'service-worker.js' })],
      });
      await builder.buildApp();
    } finally {
      process.chdir(packageDir);
    }

    const port = await freePort();
    origin = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [path.join(root, '.output/server/index.mjs')], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NITRO_PORT: String(port), NITRO_HOST: '127.0.0.1' },
      stdio: 'ignore',
    });
    await waitForServer(`${origin}/fonts/body.woff2`);
  }, 120_000);

  afterAll(async () => {
    server?.kill();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('serves the whole final service worker, not a cut-off older copy', async () => {
    const onDisk = await readFile(path.join(root, '.output/public/service-worker.js'));
    const response = await fetch(`${origin}/service-worker.js`);
    const served = Buffer.from(await response.arrayBuffer());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBe(String(onDisk.byteLength));
    expect(served.equals(onDisk)).toBe(true);
  });

  it('precaches the public files Nitro copies, and never the service worker itself', async () => {
    const response = await fetch(`${origin}/service-worker.js`);
    const served = await response.text();

    expect(served).toContain('fonts/body.woff2');
    expect(served).not.toContain('"url":"service-worker.js"');
  });
});
