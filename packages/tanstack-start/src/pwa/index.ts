/**
 * Configure `vite-plugin-pwa` for a TanStack Start app.
 *
 * - Uses the `injectManifest` strategy so apps can author custom service
 *   worker logic (push handlers, background sync, etc.) while still letting
 *   workbox compute the precache manifest.
 * - Sets `globDirectory: '.output/public'` because every TanStack Start app
 *   in this monorepo mounts Nitro in its Vite config, which emits the final
 *   client bundle to `.output/public/`. The plugin's default (`dist/`) and
 *   the legacy `dist/client/` find no JS/CSS and silently emit a 0KB
 *   precache — read `precache N entries` in the build log to verify.
 * - Sets `injectRegister: false`. TanStack Start renders no static
 *   `index.html`, so vite-plugin-pwa's auto-inject hook never runs.
 *   Register via {@link registerPwa} from `@arki/tanstack-start/pwa/client`
 *   inside `entry-client.tsx`.
 * - Defaults `manifest: false`. Most apps in this monorepo serve their own
 *   web app manifest (dynamic `/manifest.webmanifest` route or static file).
 *   Pass an explicit `manifest` if the plugin should generate one instead.
 * - Defaults `injectManifest.globIgnores` to {@link LAZY_CHUNK_IGNORES} —
 *   excludes shiki grammar/theme chunks and mermaid diagram chunks from
 *   the precache. These are dynamically imported per code-block language,
 *   theme, and diagram type, so precaching all 300+ wastes ~9 MB per
 *   install while almost no user ever needs more than a handful. Workbox
 *   falls through to the network on demand. Pass an explicit
 *   `injectManifest.globIgnores` to override (use `[]` to precache
 *   everything).
 * - Defaults `injectManifest.maximumFileSizeToCacheInBytes` to 4 MiB.
 *   Workbox's own default is 2 MiB, which vite-plugin-pwa treats as a
 *   build-blocking error rather than a warning — any single chunk over
 *   the limit fails `vite build`. 4 MiB covers real-world heavy entry
 *   chunks (a large app's main chunk is often ~2.5 MB) while still flagging genuine bloat.
 */

import { createHash } from 'node:crypto';
import { copyFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { ManifestOptions } from 'vite-plugin-pwa';
import { VitePWA } from 'vite-plugin-pwa';
import { z } from 'zod';

import { assert } from '@arki/schema';

import { LAZY_CHUNK_IGNORES } from './lazy-ignores.js';

const fileExists = async (path: string): Promise<boolean> => (await stat(path).catch(() => null)) !== null;

/**
 * The one part of vite-plugin-pwa's plugin API this module calls. The API sits on the
 * `vite-plugin-pwa` plugin's untyped `api` field, so it is checked at runtime.
 */
const pwaApiSchema = z.object({ generateSW: z.function({ input: [], output: z.promise(z.void()) }) });

/**
 * Build the final service worker and place it in Nitro's served output, before Nitro reads it.
 *
 * vite-plugin-pwa writes the built SW to Vite's `outDir` (`dist/`), but every TanStack Start app
 * in this monorepo serves `.output/public/` (assembled by Nitro) — without this step the SW
 * registration 404s in production and the whole PWA layer (offline, push) silently never
 * activates. Same impedance mismatch as the `globDirectory` note above.
 *
 * Timing is the whole point. Nitro's build runs: client and SSR environments, then copies
 * `public/` into `.output/public`, then builds the `nitro` environment, whose public-asset table
 * records each file's size and etag; the server sends that size as `content-length`. The SW's
 * precache must list the `public/` files, so it is only final after that copy, and it must be
 * in place before the table is read. The `nitro` environment's `buildStart` is the one moment
 * between the two. (vite-plugin-pwa's own `closeBundle` also builds the SW, but after every
 * environment, too late for the table: browsers then got a cut-off script and no SW installed.)
 */
function createSwOutputSyncPlugin(swFileName: string, pwaApi: unknown): Plugin {
  let root = '';
  let outDir = 'dist';

  return {
    name: 'arki:pwa-sw-output-sync',
    apply: 'build',
    applyToEnvironment: environment => environment.name === 'nitro',
    configResolved(config) {
      root = config.root;
      outDir = config.build.outDir;
    },
    async buildStart() {
      const publicDir = path.resolve(root, '.output/public');
      if (!(await fileExists(publicDir))) return;

      assert(pwaApi, pwaApiSchema, { at: 'vite-plugin-pwa api' });
      await pwaApi.generateSW();

      // vite-plugin-pwa resolves the SW against the client build's outDir;
      // check both the configured outDir and the conventional `dist/`.
      const candidates = [path.resolve(root, outDir, swFileName), path.resolve(root, 'dist', swFileName)];
      for (const source of candidates) {
        if (!(await fileExists(source))) continue;
        const target = path.resolve(publicDir, swFileName);
        // TanStack Start can point this outDir at `.output/public` itself: the SW is already in place.
        if (source === target) return;
        await copyFile(source, target);
        const mapSource = `${source}.map`;
        if (await fileExists(mapSource)) {
          await copyFile(mapSource, `${target}.map`);
        }
        return;
      }
      this.error(`[arki:pwa] built ${swFileName} not found in ${candidates.join(' or ')}`);
    },
  };
}

type InjectManifestOverrides = {
  /**
   * Additional URLs to precache (e.g., the home route).
   */
  additionalManifestEntries?: (string | { url: string; revision: string | null })[];

  /**
   * Maximum size, in bytes, of a single file workbox will precache.
   * Files larger than this fail the build (vite-plugin-pwa treats the
   * Workbox warning as fatal). Defaults to 4 MiB — enough headroom for
   * heavy entry chunks (e.g. a ~2.5 MB main bundle) while still
   * acting as a guardrail against accidentally precaching very large
   * assets. Bump higher if your app legitimately needs to precache files
   * over 4 MiB; consider code-splitting first.
   * @default 4_194_304 (4 MiB)
   */
  maximumFileSizeToCacheInBytes?: number;

  /**
   * Glob patterns (relative to `globDirectory`) of files to exclude from
   * the precache. Defaults to {@link LAZY_CHUNK_IGNORES} (shiki grammar
   * and theme chunks, mermaid diagram chunks). Pass an explicit value to
   * override — including `[]` to precache everything.
   *
   * To **add** patterns on top of the default, spread the constant:
   *
   * @example
   * ```ts
   * import { createPwaPlugin, LAZY_CHUNK_IGNORES } from '@arki/tanstack-start/pwa';
   *
   * createPwaPlugin({
   *   injectManifest: {
   *     globIgnores: [...LAZY_CHUNK_IGNORES, '**\/heavy-vendor-*.js'],
   *   },
   * });
   * ```
   */
  globIgnores?: string[];
};

export {
  LAZY_CHUNK_IGNORES,
  MERMAID_DIAGRAM_IGNORES,
  SHIKI_LANG_IGNORES,
  SHIKI_THEME_IGNORES,
} from './lazy-ignores.js';

export type CreatePwaPluginOptions = {
  /**
   * Web App Manifest. Pass `false` (default) to keep an app-owned manifest
   * as the single source of truth.
   */
  manifest?: Partial<ManifestOptions> | false;

  /**
   * Workbox precache glob patterns, resolved inside `.output/public`.
   * @default ['**\/*.{js,css,html,woff,woff2}']
   */
  globPatterns?: string[];

  /**
   * Source directory for the SW file, relative to project root.
   * @default 'src'
   */
  srcDir?: string;

  /**
   * SW filename inside `srcDir`.
   * @default 'service-worker.ts'
   */
  filename?: string;

  /**
   * Additional `injectManifest` overrides.
   */
  injectManifest?: InjectManifestOverrides;

  /**
   * A user-free page of the app (a route with `ssr: false`) to precache with the built files. Pass
   * the same URL to `setupOfflineNavigation({ shellUrl })` in the service worker. Precached, it
   * survives `clearCachesOnUserChange` (which keeps only the precache) and is fetched again exactly
   * when the build changes: its revision is a hash of every other precached file.
   */
  shellUrl?: string;
};

export function createPwaPlugin(options: CreatePwaPluginOptions = {}): Plugin[] {
  const {
    manifest = false,
    globPatterns = ['**/*.{js,css,html,woff,woff2}'],
    srcDir = 'src',
    filename = 'service-worker.ts',
    injectManifest = {},
    shellUrl,
  } = options;

  const {
    globIgnores = [...LAZY_CHUNK_IGNORES],
    maximumFileSizeToCacheInBytes = 4 * 1024 * 1024,
    ...restInjectManifest
  } = injectManifest;

  const swFileName = filename.replace(/\.[cm]?[jt]sx?$/, '.js');
  const pwaPlugins = VitePWA({
    registerType: 'autoUpdate',
    injectRegister: false,
    strategies: 'injectManifest',
    srcDir,
    filename,
    manifest,
    injectManifest: {
      globDirectory: '.output/public',
      globPatterns,
      // The SW sits in `.output/public` next to the files it precaches; it must never list itself.
      globIgnores: [...globIgnores, swFileName],
      maximumFileSizeToCacheInBytes,
      ...restInjectManifest,
      // The shell's HTML names the build's hashed files, so it changes when they do.
      ...(shellUrl === undefined
        ? {}
        : {
            manifestTransforms: [
              entries => {
                const revision = createHash('sha256')
                  .update(entries.map(entry => `${entry.url} ${entry.revision ?? ''}`).join('\n'))
                  .digest('hex')
                  .slice(0, 16);
                return { manifest: [...entries, { url: shellUrl, revision, size: 0 }], warnings: [] };
              },
            ],
          }),
    },
  });
  const pwaApi: unknown = pwaPlugins.find(plugin => plugin.name === 'vite-plugin-pwa')?.api;

  return [...pwaPlugins, createSwOutputSyncPlugin(swFileName, pwaApi)];
}
