import path from 'node:path';

import type { tanstackStart } from '@tanstack/react-start/plugin/vite';
import type { NitroModule } from 'nitro/types';
import type { Plugin } from 'vite';

/**
 * Packages whose server-only subpaths are reached from the client module graph
 * **only** through TanStack Start `server.handlers` (which are stripped from the
 * client bundle), yet are eagerly followed by Vite's dev dep-scanner.
 *
 * `@arki/admin` publishes its `./server` subpath under `node`/`types` conditions
 * only (it reads secrets + `node:crypto`). It enters the graph via the
 * `GET /api/fleet` route handler that every Foreman-federated app mounts. The
 * dev dep-scanner crawls the route tree from `router.tsx`, follows the static
 * import into `@arki/admin/server`, and fails to resolve a `node`-only subpath
 * under browser conditions — aborting the scan ("Failed to run dependency
 * scan"). Excluding the package halts the crawl at the import boundary.
 */
const FLEET_SERVER_ONLY_PACKAGES = ['@arki/admin'] as const;

/**
 * Every `@arki/*` package, bundled into the SSR build instead of left external.
 *
 * Some packages publish TypeScript source as their `import` target
 * (`@arki/ui`, `@arki/icons`) or reach one from built code (`@arki/seo/react`
 * imports `@arki/icons/phosphor`). Left external, the SSR output imports them
 * from `node_modules`, and Node refuses to strip types there
 * (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`): Nitro's prerender of
 * `/robots.txt` and `/sitemap.xml` answers 500. Bundled, Vite compiles them
 * like the app's own code.
 */
const BUNDLED_IN_SSR = [/^@arki\//];

/**
 * Makes a request for a missing build asset get Nitro's own 404, which carries
 * no `Cache-Control`.
 *
 * Nitro's Vite plugin serves the client `assets/` folder as part of the root
 * public dir, which falls through to the app, and adds
 * `public, max-age=31536000, immutable` to every `/assets/**` response. So a
 * chunk this server does not have (during a deploy swap, new HTML reaches the
 * old container) gets the app's not-found HTML page, cached for a year. On
 * 2026-10-24 Cloudflare held such a 404 for every JS chunk of hyphenateit.com,
 * and no page ran its JS.
 *
 * Registering `/assets` as its own public-asset base with `fallthrough: false`
 * sends a miss to Nitro's static handler, which deletes `Cache-Control` before
 * it throws the 404 (`nitro/dist/runtime/internal/static.mjs`). The asset
 * manifest is one scan of `output.publicDir`, so no file is listed twice.
 * Production only: in dev, Vite serves the modules itself.
 */
const missingAssetsNotCached: NitroModule = {
  name: 'arki:tanstack-start:missing-assets-not-cached',
  setup(nitro) {
    if (nitro.options.dev) return;
    // Nitro's Vite plugin sets the client `assetsDir` to `buildAssetsDir`, else Vite's default.
    const assetsDir = nitro.options.buildAssetsDir ?? 'assets';
    nitro.options.publicAssets.push({
      baseURL: `/${assetsDir}`,
      dir: path.resolve(nitro.options.output.publicDir, assetsDir),
      fallthrough: false,
    });
  },
};

/**
 * Vite plugin for Foreman-federated TanStack Start apps.
 *
 * Excludes server-only packages reached through the `GET /api/fleet` handler
 * from the client dev dep-scan, so the scanner stops at the server-import
 * boundary instead of failing to resolve a `node`-only subpath under browser
 * conditions. No-op for the client/SSR bundles themselves — TanStack Start
 * already strips `server.handlers` from the client output.
 *
 * Bundles every `@arki/*` package into the SSR build, next to the app's own
 * `ssr.noExternal` entries (Vite merges the lists). See `BUNDLED_IN_SSR`.
 *
 * Also installs a Nitro module (Nitro's Vite plugin installs any plugin's
 * `nitro` field) so a missing `/assets/*` file is never cached as a 404 for a
 * year. See `missingAssetsNotCached`.
 *
 * In `vite dev`, gives each `server.port` its own prebuilt-deps folder
 * (`node_modules/.vite/port-<port>`), so two dev servers of one app never
 * rewrite each other's chunks. An app that sets `cacheDir` keeps it.
 *
 * Every TanStack Start app in the fleet adds it to `plugins`, and so does the
 * application template.
 */
export function fleetVite(): Plugin & { nitro: NitroModule } {
  return {
    name: 'arki:tanstack-start:fleet',
    config(userConfig, { command }) {
      // One prebuilt-deps folder per dev-server port. An e2e stack runs a second `vite` of the same
      // app on another port; with one shared folder, whichever server re-optimizes rewrites the
      // chunks the other is still serving, and the browser loads two copies of a library (two React
      // contexts: "No QueryClient set" under a provider that is there). Apps set `strictPort`, so a
      // port names exactly one server. An app's own `cacheDir` wins.
      const port = userConfig.server?.port;
      const ownCacheDir = command === 'serve' && port !== undefined && userConfig.cacheDir === undefined;
      return {
        ...(ownCacheDir ? { cacheDir: `node_modules/.vite/port-${port}` } : {}),
        optimizeDeps: {
          exclude: [...FLEET_SERVER_ONLY_PACKAGES],
        },
        ssr: {
          noExternal: BUNDLED_IN_SSR,
        },
      };
    },
    nitro: missingAssetsNotCached,
  };
}

type StartRouterOptions = NonNullable<NonNullable<Parameters<typeof tanstackStart>[0]>['router']>;

/**
 * One lazy chunk per route: the loader travels with the component.
 *
 * By default TanStack Router splits the component out of a route but keeps its
 * loader in the entry chunk, so the first page downloads every route's loader
 * imports: validators, server-function stubs, content. Grouping loader and
 * component keeps it one request per route and an entry chunk that holds the
 * router only. Pass as `tanstackStart({ router: { codeSplittingOptions: oneChunkPerRoute } })`.
 */
export const oneChunkPerRoute: NonNullable<StartRouterOptions['codeSplittingOptions']> = {
  defaultBehavior: [['loader', 'component'], ['pendingComponent'], ['errorComponent'], ['notFoundComponent']],
};

/** No newline: prepended on the entry's first line, so line numbers in stack traces and source maps hold. */
const ZOD_COMPILE_IMPORT = `import 'zod/compile';`;

/**
 * Compiled Zod on the server: every schema the server constructs parses
 * through a generated validator instead of the interpreter (Zod's own median
 * is 2.4x, more for wide objects). This covers oRPC input validation, server
 * function validators, env and every other `parse` on the server.
 *
 * Zod's `zod/compile` shim compiles the schemas constructed after it loads, so
 * it must be the first import of the server bundle. This plugin prepends that
 * import to every entry module of the server build (TanStack Start's own
 * server entry included), whether the app configures `server.entry` or not.
 * ES modules evaluate imports in order, so the shim installs before the route
 * tree, the Dot app and every other module construct a schema. The client is
 * untouched: the compiler is 7 KB and the browser runs no hot validation loop.
 * A schema the compiler cannot model (async refinements, transforms,
 * `z.coerce`, recursion) falls back to the interpreter with the same results.
 */
export function zodCompiled(): Plugin {
  return {
    name: 'arki:tanstack-start:zod-compiled',
    // Build only: the dev server's module info has no `isEntry` (reading it throws), and dev has no hot loop to speed up.
    apply: 'build',
    applyToEnvironment: environment => environment.config.consumer === 'server',
    transform(code, id) {
      // Rolldown resolves the build entries itself, so `resolveId` never sees them; the module info does.
      if (this.getModuleInfo(id)?.isEntry !== true) return;
      return { code: ZOD_COMPILE_IMPORT + code, map: null };
    },
  };
}
