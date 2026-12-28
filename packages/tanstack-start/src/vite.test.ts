/**
 * The build-time helpers of `@arki/tanstack-start/vite`, checked on real
 * `vite build` output of small fixtures: compiled Zod must reach the server
 * bundle (shim first, before Zod itself) and never the client bundle. The win
 * of each helper only exists if the output shows it.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InlineConfig } from 'vite';
import { build, createServer, resolveConfig } from 'vite';
import { describe, expect, it } from 'vitest';

import { oneChunkPerRoute, startVite, zodCompiled } from './vite';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'vite');

/** The code of every chunk a silent, in-memory `vite build` of the fixture project produced. */
async function builtCode(config: InlineConfig): Promise<string> {
  const result = await build({
    ...config,
    root: fixtures,
    configFile: false,
    logLevel: 'silent',
    build: { ...config.build, write: false },
  });
  const outputs = Array.isArray(result) ? result : [result];
  return outputs
    .flatMap(output => ('output' in output ? output.output : []))
    .map(chunk => ('code' in chunk ? chunk.code : ''))
    .join('\n');
}

/** A silent dev server of an empty project at `root`, with `startVite()`, on port 5287 (no socket opened). */
function startServer(root: string) {
  return createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [startVite()],
    server: { port: 5287, middlewareMode: true, ws: false },
  });
}

/** What that dev server wrote to its log file. */
function devLog(root: string): string {
  return readFileSync(path.join(root, '.local', 'dev-5287.log'), 'utf8');
}

describe('zodCompiled', () => {
  it('server bundle: every Zod import loads the compile shim first', async () => {
    const code = await builtCode({
      plugins: [zodCompiled()],
      build: { ssr: 'zod-server.ts' },
    });
    const shim = code.search(/["']zod\/compile["']/);
    const zod = code.search(/from\s*["']zod["']/);
    expect(shim).toBeGreaterThanOrEqual(0);
    expect(zod).toBeGreaterThanOrEqual(0);
    expect(shim).toBeLessThan(zod);
  });

  it('client bundle: untouched, the browser keeps the plain parser', async () => {
    const code = await builtCode({
      plugins: [zodCompiled()],
      build: { rollupOptions: { input: path.join(fixtures, 'zod-client.ts'), external: ['zod', 'zod/compile'] } },
    });
    expect(code).toMatch(/from\s*["']zod["']/);
    expect(code).not.toMatch(/zod\/compile/);
  });

  it('dev server: serves server modules unchanged instead of crashing every app on `vite dev`', async () => {
    const server = await createServer({
      root: fixtures,
      configFile: false,
      logLevel: 'silent',
      plugins: [zodCompiled()],
      server: { middlewareMode: true, ws: false },
    });
    try {
      const result = await server.environments.ssr.transformRequest('/zod-server.ts');
      expect(result?.code).not.toMatch(/zod\/compile/);
    } finally {
      await server.close();
    }
  });
});

describe('oneChunkPerRoute', () => {
  it('groups the loader with the component and leaves the fallbacks on their own', () => {
    expect(oneChunkPerRoute.defaultBehavior).toEqual([
      ['loader', 'component'],
      ['pendingComponent'],
      ['errorComponent'],
      ['notFoundComponent'],
    ]);
  });
});

describe('startVite', () => {
  // Vite reports plugin names in errors and logs; a name that says "fleet" points at the wrong package.
  it('is named after the package, not a fleet', () => {
    expect(startVite().name).toBe('arki:tanstack-start');
  });

  // An @arki package left external is imported from node_modules at prerender, where Node will not
  // strip the TypeScript some of them publish: the SSR build must bundle every one, and still bundle
  // what the app lists itself.
  it('SSR bundles every @arki package next to the app’s own noExternal entries', async () => {
    const config = await resolveConfig(
      { root: fixtures, configFile: false, logLevel: 'silent', plugins: [startVite()], ssr: { noExternal: ['react-tweet'] } },
      'build',
    );
    const noExternal = config.environments['ssr']?.resolve.noExternal;
    const bundled = (name: string) =>
      noExternal === true ||
      (Array.isArray(noExternal) && noExternal.some(entry => (typeof entry === 'string' ? entry === name : entry.test(name))));

    expect(bundled('@arki/icons')).toBe(true);
    expect(bundled('@arki/seo')).toBe(true);
    expect(bundled('react-tweet')).toBe(true);
    expect(bundled('react')).toBe(false);
  });

  // Two dev servers of one app (yours on its port, an e2e stack on another) must not share the
  // prebuilt-deps folder. When one rebuilds it, the other serves old and new chunks mixed: two
  // copies of a library, two React contexts ("No QueryClient set" from a provider that is there).
  it('dev server: each port prebuilds its deps into its own cache folder', async () => {
    const cacheDirFor = async (port: number) => {
      const config = await resolveConfig(
        { root: fixtures, configFile: false, logLevel: 'silent', plugins: [startVite()], server: { port } },
        'serve',
      );
      return config.cacheDir;
    };

    expect(await cacheDirFor(5200)).toBe(path.join(fixtures, 'node_modules/.vite/port-5200'));
    expect(await cacheDirFor(5201)).toBe(path.join(fixtures, 'node_modules/.vite/port-5201'));
  });

  // TanStack Start scans only entry-client and router for the browser, yet src/start.ts runs there
  // too. What start.ts imports (`@arki/date/tanstack` in every app) was found mid-page, the deps
  // were rebuilt, the page reloaded, and in that window pages broke ("does not provide an export
  // named 'default'", "Failed to fetch dynamically imported module").
  it('dev server: the browser dependency scan reads src/start.ts, next to the framework’s entries', async () => {
    const config = await resolveConfig(
      {
        root: fixtures,
        configFile: false,
        logLevel: 'silent',
        plugins: [startVite()],
        // Stands in for the entries TanStack Start's plugin sets; Vite merges the lists.
        environments: { client: { optimizeDeps: { entries: ['src/entry-client.tsx', 'src/router.tsx'] } } },
      },
      'serve',
    );
    const entries = config.environments['client']?.optimizeDeps.entries;

    expect(entries).toEqual(expect.arrayContaining(['src/entry-client.tsx', 'src/router.tsx', 'src/start.{ts,tsx}']));
  });

  it('dev server: an app’s own cacheDir wins', async () => {
    const config = await resolveConfig(
      { root: fixtures, configFile: false, logLevel: 'silent', plugins: [startVite()], server: { port: 5200 }, cacheDir: '.cache/vite' },
      'serve',
    );
    expect(config.cacheDir).toBe(path.join(fixtures, '.cache/vite'));
  });

  // A dev error ("Failed to fetch dynamically imported module") is often explained by one line the
  // server printed a moment before ("optimized dependencies changed. reloading"). The terminal
  // scrolls it away; the file keeps it, so the line can be found after the fact.
  describe('dev log', () => {
    it('what the optimizer prints lands in .local/dev-<port>.log, without colours', async () => {
      const root = mkdtempSync(path.join(tmpdir(), 'fleet-dev-log-'));
      const server = await startServer(root);
      try {
        // The optimizer logs through its environment's logger, in colour.
        server.environments.client.logger.info('\u{1B}[32moptimized dependencies changed. reloading\u{1B}[39m');
        expect(devLog(root)).toMatch(/info \(client\) optimized dependencies changed\. reloading\n/);
        expect(devLog(root)).not.toContain('\u{1B}');
      } finally {
        await server.close();
      }
    });

    it('a restart adds to the log, so what the server said before it stays readable', async () => {
      const root = mkdtempSync(path.join(tmpdir(), 'fleet-dev-log-'));
      const first = await startServer(root);
      first.config.logger.error('Internal server error: before the restart');
      await first.close();
      const second = await startServer(root);
      second.config.logger.warn('after the restart');
      await second.close();

      expect(devLog(root)).toContain('before the restart');
      expect(devLog(root)).toContain('after the restart');
    });
  });
});
