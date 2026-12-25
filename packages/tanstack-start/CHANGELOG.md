# @arki/tanstack-start

## 0.6.1

### Patch Changes

- 4e5561e: The PWA build no longer fails with `ENOENT … copyfile service-worker.js.map` on the current TanStack Start and Nitro. Their Nitro build now uses `.output/public` as its output folder, so the built service worker is already where it is served. The sync step now leaves it in place instead of copying the file onto itself.

  no docs impact: the README does not describe the build output folders, and the plugin options do not change.
  no demo impact: the demos do not build a PWA.

- Updated dependencies [c07c33e]
- Updated dependencies [2bdee2f]
- Updated dependencies [83ef63c]
- Updated dependencies [78643df]
  - @arki/ui@0.3.1
  - @arki/dot@0.11.3
  - @arki/schedule@0.2.3

## 0.6.0

### Minor Changes

- 9a5a6a8: Breaking: the Sentry entries and helpers now name the job, not the product. `./sentry/client`, `./sentry/server`, `./sentry/browser` and `./sentry/bridge` are `./error-reporting/client`, `./error-reporting/server`, `./error-reporting/browser` and `./error-reporting/bridge`. `initSentryClient` and `initSentryServer` are `initErrorReportingClient` and `initErrorReportingServer` (with `InitErrorReportingClientOptions` and `InitErrorReportingServerOptions`), and `registerSentryCapture` is `registerErrorCapture`. The middleware helpers from `@sentry/tanstackstart-react` are re-exported as `errorReportingFunctionMiddleware`, `errorReportingRequestMiddleware`, `wrapFetchWithErrorReporting` and `wrapMiddlewaresWithErrorReporting`. The devtools panel reads `VITE_ERROR_REPORTING_DSN` instead of `VITE_SENTRY_DSN`. The old names are gone, with no aliases. The SDK is still Sentry's (`@sentry/*` peers, the `Sentry` namespace), so any server that accepts Sentry's event format receives the reports, such as GlitchTip. Upgrade steps: `docs/upgrades/0.5.0-to-0.6.0.md`.

  no demo impact: no demo shows error reporting.

- 6b66dd6: `fleetVite()` no longer installs a Nitro module, and its return type is now `Plugin` (was `Plugin & { nitro: NitroModule }`). Nitro 3.0.261103-rc does the module's job itself: it serves the client `assets/` folder as its own public-asset base and answers a missing file there with a 404 and `Cache-Control: no-store`, so a missing chunk is still never cached as a 404 for a year. The old module also made every build fail on that Nitro, because it registered `.output/public/assets` as a public-asset source inside the output folder Nitro clears. Needs `nitro` 3.0.261103-rc or later.

  no docs impact: the guide never described the module; the source comment that did is gone with it.
  no demo impact: no demo builds a TanStack Start app.

### Patch Changes

- 233cae0: `fleetVite()` now gives each dev-server port its own prebuilt-deps folder, `node_modules/.vite/port-<port>`. Before, a second `vite dev` of the same app (an e2e stack on another port) shared `node_modules/.vite` with the first. Whichever server re-optimized rewrote the chunks the other was still serving, and the browser loaded two copies of a library. With two copies of TanStack Query, the auth UI threw "No QueryClient set" under a provider that was there. An app that sets its own `cacheDir` keeps it. The first `vite dev` after the upgrade prebuilds its deps once into the new folder.

  no docs impact: README `fleetVite()` row updated in this change. no demo impact: demos start one dev server each.

- 2a96ccf: Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.
- e2c685e: `initSentryClient` no longer sends a view transition the browser skipped. When a second transition starts before the first ends (a second click, a page change during an animation), the browser rejects the first one's `ready` promise with `AbortError: Transition was skipped`. TanStack Router starts a transition per navigation and does not catch it, so every fast double click reached the error tool as an unhandled rejection, though the page updated as asked. The filter matches only an `AbortError` whose message names the transition, before and after the SDK loads; other aborts and other transition errors are still sent.

  no demo impact: no demo shows error reporting.

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- 8c6112c: `fleetVite()` now copies every line the dev server prints to `.local/dev-<port>.log` in the app folder, without colours and with local times. A browser error such as "Failed to fetch dynamically imported module" is often explained by a line the server printed a moment before ("optimized dependencies changed. reloading"), which the terminal has scrolled away by the time someone looks. Each line is written at once, so a crash keeps its last words; a restart adds to the file, which starts over past 10 MB. `vite build` writes no log.

  no docs impact: README `fleetVite()` row updated in this change. no demo impact: demos read no log file.

- 773e102: `fleetVite()` now adds `src/start.ts` to the browser dependency scan. TanStack Start scans only `entry-client` and `router` for the browser, but `start.ts` runs there too. What it imports (`@arki/date/tanstack` in every fleet app) was found only when the first page loaded it. Vite then rebuilt its deps and reloaded the page, and pages loading in that window failed: "does not provide an export named 'default'" or "Failed to fetch dynamically imported module". Vite merges the entry with the framework's list; an app without the file is not affected.

  no docs impact: README `fleetVite()` row updated in this change. no demo impact: demos pick up the scan entry with no change.

- eecd5ee: `registerStaleChunkReload()` (also turned on by `registerPwa()`) now calls `preventDefault()` on the `vite:preloadError` it recovers from with a reload. Before, Vite still threw the load error into the app, so error reporting filed an issue for every stale tab after a deploy. Errors it does not recover from (offline, or a second failure within 10 seconds) still throw.

  no docs impact: docs do not describe the event handling.
  no demo impact: no demo shows this.

- Updated dependencies [b06a9aa]
- Updated dependencies [2a96ccf]
- Updated dependencies [766dc71]
- Updated dependencies [c5a3bf7]
- Updated dependencies [c0637e6]
- Updated dependencies [4f8d65c]
- Updated dependencies [4864038]
  - @arki/dot@0.11.2
  - @arki/schedule@0.2.2

## 0.5.0

### Minor Changes

- a1a3bb4: `captureException` (`./sentry/bridge`) now returns the Sentry event id, or `undefined` when Sentry is off (no `initSentryClient` / `initSentryServer`, no DSN, or the SDK failed). A page can show it as an error reference that support finds in Sentry.

  Breaking:

  - `CaptureHandler` must return `string | undefined`: the id of the event it sent, or `undefined`. A handler that returns nothing no longer type-checks.
  - `CaptureHint.contexts` is `Record<string, Record<string, unknown>>`: each named context is an object, as Sentry requires. This lets the browser client pass the hint to Sentry without a cast.

  On the browser, an error captured while the SDK is still loading gets its id at once; the event is sent later under that same id. If the SDK then fails to load, or more than 50 errors wait, that id is never sent.

  Docs: `docs/agent-guide.md` "Start Sentry" names the returned id. no demo impact: no demo calls the bridge.

### Patch Changes

- c7fee62: `registerPwa` takes `onNeedReload`. In `autoUpdate` mode the page reloads by itself when a deploy's service worker takes control; pass `onNeedReload` to show a notice instead and reload when the reader chooses. `RegisterPwaOptions` is now typed from `vite-plugin-pwa`'s own `RegisterSWOptions`, so it cannot drift from the plugin.

  no docs impact: the option is documented on `RegisterPwaOptions`; `llms.txt` already lists the type.
  no demo impact: no demo registers a service worker.

- 59a81bd: The dev error report ("Copy for agent" in `DevDiagnostics`) now reports a thrown value that is not an Error as itself: `NonErrorThrown`, "The page threw a non-Error value (boolean): true". It used to wrap the value in a new Error, so the report's stack was the Copy button's own and pointed the agent at the wrong code.

  The report also says what threw: the `beforeLoad` or `loader` of the failed route(s), or a component while rendering.

  Docs: none needed. no demo impact.

## 0.4.0

### Minor Changes

- 786ac74: Fix: the service worker Nitro served was cut off, so no browser ever installed it (no offline, no
  push). Nitro recorded `/service-worker.js` with the size of an early copy, before `public/` was
  copied in, and the final file was written later; browsers got the old `content-length` and a
  truncated script. `createPwaPlugin` now writes the final service worker during the Nitro build,
  after `public/` and before Nitro records sizes, and fails the build if it is missing. The service
  worker no longer lists itself in its own precache. Every app using `createPwaPlugin` gets the fix on
  its next build; no config change.

  Fix: `registerPwa`'s stale-chunk reload no longer reloads offline, where a failed chunk means no
  network, not a new deploy; the reload swapped a working page for the browser's offline error page.

  New `isomorphicRpcLink({ requestRpc, browser })` in `@arki/tanstack-start/orpc/client`: one oRPC
  client that calls the request's in-process `rpc` during a server render (the visitor's cookie, no
  HTTP round trip) and `browser` (an `RPCLink`) in the browser, so route loaders share one client and
  one set of query keys on both sides.

  Offline pages never opened as a document: `setupOfflineNavigation({ shellUrl })` serves a user-free
  page of the app (a route with `ssr: false`) at the asked URL when a navigation fails and was never
  cached, so the client router renders it from the device's data instead of redirecting to
  `fallbackUrl`; with no cached `fallbackUrl` either, the fallback URL gets the shell too. Pass the
  same URL to `createPwaPlugin({ shellUrl })`: it is precached with the build (revision = a hash of
  the other precached files, so it is fetched again exactly when the build changes) and survives
  `clearCachesOnUserChange`, which deletes every cache but the precache on a first sign-in.

- f52067a: `initSentryClient` loads `@sentry/react` late. It returns at once and imports the SDK with a dynamic
  `import()` after the page's `load` event and an idle moment, so the SDK no longer sits in the app's
  entry chunk and never competes with the page's first requests. With no DSN it is never downloaded.
  Errors sent through `captureException` (`./sentry/bridge`) and uncaught errors and rejections from
  before the SDK loads are kept, up to 50, and sent once it is ready.

  Breaking (0.x minor):

  - Sentry is no longer initialized when `initSentryClient` returns. Report errors through
    `captureException` from `./sentry/bridge`, which keeps them until the SDK is ready.
  - The `Sentry` namespace moved from `./sentry/client` to the new `./sentry/browser` entry. Re-exporting
    it from `./sentry/client` kept the whole SDK in every page's entry chunk. Change
    `import { Sentry } from '@arki/tanstack-start/sentry/client'` to
    `import { Sentry } from '@arki/tanstack-start/sentry/browser'`; importing it loads the SDK with the page.

  no demo impact: no demo calls `initSentryClient`.

- 227bb81: Dev error pages with the request's server log, and **Copy for agent**.

  - `devTrace()` (from `./server`) is a log channel that keeps recent records grouped by request. Pass it to `startServer(app, { trace })` and `withServerErrorOverlay(handler, { trace })`. It is refused when `NODE_ENV` is `production`.
  - With `trace`, a boot failure answers a browser with an error page (root cause, cause chain, fix hint, the request's log lines) instead of the bare `tanstack_start.unavailable` JSON. JSON callers get the same envelope plus `error.debug`.
  - With `trace`, each request runs in a log context with its `requestId`, answers with `x-request-id`, and `GET /__arki/trace[/<requestId>]` serves the kept records.
  - `RootErrorComponent` shows the server requests that logged an error since the page loaded, and copies a Markdown report for an agent. `DevDiagnostics` (from `./error`) is the same block for an app's own error page. The devtools get a "Server trace" tab.
  - `StartService.context(request, signal, requestId?)` takes the request id, so the context and the logs share one id.
  - `withServerErrorOverlay` uses the same page as the boot failure.

  Without `trace`, nothing changes: production answers stay as they were.

  no demo impact: the demos do not boot a Dot app.

### Patch Changes

- ef1e7b5: oRPC moves to 1.16.5 and TanStack Query to 5.108.2, the versions the apps already run. The whole oRPC family is now pinned exactly: `@orpc/openapi` pins its siblings exactly, so a `^` range on the others let them float to 1.16.6 and installed a second copy of `@orpc/server`, `@orpc/client` and `@orpc/contract` beside it. No docs impact: no API changed. No demo impact: demos take the same catalog.

  no docs impact: no API changed, only dependency versions moved.
  no demo impact: demos take the same catalog.

- 46825da: Publish `src/` next to `dist/`. The `.js.map` files point at `../../src/*.ts`, which were missing from the package, so Vite printed "Sourcemap points to missing source files" for every module it loaded. Test files and fixtures stay out of the package.

  no docs impact: only the published file list in package.json changed.
  no demo impact: no runtime file changed, only what the package ships.

- 843e6d3: `createAppRuntime` and `startServer` take an `owner`, usually the server entry's `import.meta.url`. A new runtime with the same owner disposes the live app and waits for that before it starts its own. Before, only `import.meta.hot.dispose` did this, and Nitro's dev worker re-runs the entry after an edit without calling it: the old app stayed live beside the new one (a second database pool, a second journal worker), and a journal with workflows refused to compose again (`BAD_DEFINITION ... compose workflows once per initJournal()`), so every request answered 503 until a restart. Pass `owner: import.meta.url` next to `hot: import.meta.hot`. No docs impact beyond `docs/operations.md`, the `startServer` README example and `llms.txt`, which this change updates. No demo impact: no demo has a server entry.

  no demo impact: no demo has a server entry.

- 227bb81: `isomorphicRpcLink`: `requestRpc` may return a promise of the request's client, for apps whose gateway builds it on demand (`rpc.client(headers)`). The call waits for it instead of treating the promise as a client.
- e5880d1: `startServer` also accepts a function that returns the app: `startServer(() => app, options)`. It runs once, at boot (the first request, or at once with `eager`), never when the module loads. An app whose entrypoints depend on the env can now be built from it: `vite build` loads the server entry without the app's env. A throw from the function is a boot failure, logged and answered 503. The README section "An app built at boot" shows it.
- Updated dependencies [ef1e7b5]
- Updated dependencies [f74068b]
- Updated dependencies [a094fe4]
- Updated dependencies [843e6d3]
  - @arki/dot@0.11.1
  - @arki/schedule@0.2.1

## 0.3.2

### Patch Changes

- 0464500: Internal lint cleanup in the devtools, Sentry, error overlay and Vite helpers, with no change in behavior.
- 4f24c6d: Declares the engines it supports and documents them in the README.
- 4f24c6d: The runtime claims are now proven per entry, and the README tables show it.

  - `@arki/geo/geocoding` runs on Node, Bun and Deno only (package.json `arki.entryRuntimes`):
    `node-geocoder` needs Node's `readline`. The rest of `@arki/geo` runs on all five engines.
  - `@arki/seo/react` and `@arki/tanstack-start/error` are bundler-only entries. They are now proven as a
    bundle on each engine they claim, which is how an app loads them.
  - `@arki/queue` now passes on Deno, run straight from `node_modules` as a Deno app does.
  - `@arki/payments-native` now passes on Hermes.

  No code in these packages changed.

  no docs impact: README runtime sections only.
  no demo impact: no behaviour change.

- 53d25f7: The README has an `## Observability` section: no spans of its own, because the app server, oRPC and the mounted packages already span each request. No code change.
- Updated dependencies [53d25f7]
- Updated dependencies [0464500]
- Updated dependencies [d5c71b1]
- Updated dependencies [4f24c6d]
- Updated dependencies [46e88d2]
- Updated dependencies [5de1c76]
- Updated dependencies [00e0373]
- Updated dependencies [53d25f7]
- Updated dependencies [7fc17aa]
  - @arki/dot@0.11.0
  - @arki/schedule@0.2.0

## 0.3.1

### Patch Changes

- 452542a: `fleetVite()` bundles every `@arki/*` package into the SSR build.

  `@arki/ui` and `@arki/icons` publish TypeScript source as their `import` target, and `@arki/seo/react` imports `@arki/icons/phosphor`. Left external, the SSR output imports them from `node_modules`, where Node refuses to strip types (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), so Nitro's prerender of `/robots.txt` and `/sitemap.xml` answered 500. The rule is merged with the app's own `ssr.noExternal` list.

## 0.3.0

### Minor Changes

- 7be13e9: `@arki/tanstack-start`: the cron 401, request crashes, identity-lookup throws and the boot 503 now answer with a typed failure in the `{ error: { code, message } }` envelope (`tanstack_start.unauthenticated`, `tanstack_start.internal`, `tanstack_start.unavailable`). A failure thrown by `rpc`, `session` or `createContext` answers with its own status. The cron 401 no longer says which check failed.

  `@arki/dot`: `toJsonObject` checks the value with a schema instead of hand-written guards. Same inputs are accepted and refused, same `ARKI_DOT_E032` error.

  `@arki/tanstack-start`: `registerPwa` catches a failed load of `virtual:pwa-register` (offline first visit, blocked chunk, build without the PWA plugin) and logs a warning at `arki:tanstack-start`. No unhandled rejection; the app runs without offline support.

### Patch Changes

- Updated dependencies [fac706c]
- Updated dependencies [7be13e9]
  - @arki/dot@0.10.0
  - @arki/schedule@0.1.1

## 0.2.0

### Minor Changes

- e132ad3: `@arki/tanstack-start/dot` adds `tanstackStart()`, the TanStack Start entrypoint of a Dot app. It takes typed `needs`, a `session` and an `rpc` function, and declares the `rpc`, `auth`, `cron` and `health` mounts at their `at` paths, so `dot explain` lists them. `rpcHandlers()`, `authHandlers()`, `cronHandlers()` and `healthHandlers()` make each mount a one-line server route. `startServer(app, { hot, eager, handler })` from `@arki/tanstack-start/server` owns the app runtime and hands every Start request a typed context (`services`, `rpc`, `session()`, `requestId`, `signal`); type it once with `RequestContextOf<typeof app>` in a `Register` augmentation of `@tanstack/react-start`.

  Breaking: `createServerHandler` is removed; use `startServer`. The cron mount's `secret` and the `cors` option are functions read at boot (`secret: () => env.CRON_SECRET`), so `vite build` runs without the server env; a bad value stops the boot with `ARKI_TANSTACK_START_PLUGIN_E001` (cron secret) or `ARKI_TANSTACK_START_PLUGIN_E002` (CORS).

  `@arki/dot`: `createAppRuntime(app, { eager: true })` starts the app when the runtime is created, so a production server boots before its first request.

- a900ccc: `@arki/tanstack-start/vite` gains three build-time helpers: `reactCompiler()` runs the React Compiler on every component and hook (Babel plugin through `@rolldown/plugin-babel`); `zodCompiled()` makes every Zod schema the server constructs parse through a compiled validator by loading `zod/compile` first in the server bundle; `oneChunkPerRoute` is the `codeSplittingOptions` that keeps a route's loader in the route's own chunk instead of the entry.
- 2ef7e3a: Breaking: `reactCompiler()` is removed from `@arki/tanstack-start/vite`, with its Babel dependencies (`@babel/core`, `@rolldown/plugin-babel`, `babel-plugin-react-compiler`). Use `@vitejs/plugin-react`'s own option instead: `viteReact({ compiler: true })`, which runs the Rust React Compiler (`oxc-transform-react`; add it as a dev dependency of the app). It is much cheaper at build time than the Babel plugin, and it has to live in `viteReact()` because it replaces that plugin's JSX and Fast Refresh step.
- Breaking: the root entry `@arki/tanstack-start` no longer re-exports `RootErrorComponent` and `DevTools`, so it imports in plain Node. Import them from `@arki/tanstack-start/error` and `@arki/tanstack-start/devtools`. `./error`, `./devtools` and `./pwa/sw` are listed in `arki.bundlerOnly`; the release smoke checks them with a Vite build.

### Patch Changes

- Every entry now ships compiled JavaScript from `dist/` instead of TypeScript source, so the server entries import in plain Node. `./pwa/client` loads `virtual:pwa-register` inside `registerPwa()`, and `./pwa/sw` precaches only inside a service worker, so both import outside Vite without throwing.
- 5a20a58: `@arki/tanstack-start/pwa/client` adds `clearCachesOnUserChange(userId)` and `useClearCachesOnUserChange(userId)`. They delete the service worker's user-tied caches (every cache but the Workbox precache of built files) when the signed-in user differs from the one the caches were filled for: a sign-out, a deleted account, or a new session that replaced another user's. Who filled the caches is one Cache Storage entry holding only the user id. `clearCachesOnUserChange` resolves `true` when the caches belonged to another known user, so the app can drop that user's other offline data (such as a persisted query cache) on the same decision; pass `undefined` to the hook while the session is loading or failed to load, so an offline reload never reads as a sign-out.
- a07bccc: Remove the retired Clock abort exception code; cancellation remains the canonical SleepCancelled value. Preserve prototype-shaped operation keys in TanStack client utilities, and run Contracts native/provider inspections through identity-preserving source schemas. Forged array methods no longer bypass operation identity validation.

  Docs describe the retired code and identity guarantees. No demo impact: existing demos use live cancellation outcomes and ordinary operation keys.

- b1a89bf: `fleetVite()` stops a missing `/assets/*` file from being cached as a 404 for a year.

  Nitro serves `/assets` as part of the root public folder, so a missing chunk fell through to the app's not-found page, and that page kept Nitro's `public, max-age=31536000, immutable` header. A CDN then kept the 404 for a year. One deploy swap was enough to break every page's JS.

  `fleetVite()` now registers `/assets` as its own Nitro public-asset folder that does not fall through. A missing file gets Nitro's plain 404 with no `Cache-Control`. Production builds only. `nitro` is a new optional peer dependency (types only).

- 440c75f: Dot's kernel atom is now a **unit**, and its constructor says its role. Breaking (0.x, so a minor):

  - The builder has three steps, always in this order: `defineApp(name).infra(...).features([...]).entrypoints(...)`. `.use()`, `.useAll()` and `.serve()` are removed: write `.use(x)` as `.infra(x)`, `.useAll(list)` as `.infra(...list)`, and `.serve(x)` as `.entrypoints(x)`. `.infra(a, b)` checks the list in order, like separate calls.
  - `plugin({...})` → `infra({...})` for infrastructure (a database, a cache, a mailer, an outside client). `.infra(...)` mounts it.
  - A unit served from `.entrypoints(...)` is now `entrypoint({...})`.
  - `driven(features => plugin({...}))` → `infra.fromFeatures(features => unit({...}))`; `driver(features => plugin({...}))` → `entrypoint.fromFeatures(features => unit({...}))`. `unit({...})` is the role-less atom and belongs only inside `fromFeatures`.
  - `@arki/dot/plugin` → `@arki/dot/unit`. Every `Plugin*` type is now `Unit*` (`Unit`, `AnyUnit`, `UnitNeeds`, `UnitPhases`, ...); `Driver` / `Driven` → `EntrypointBinder` / `InfraBinder`; `DotPluginError` → `DotUnitError`; `testPlugin` → `testUnit`; `initPlugins` → `initUnits` (its factory method `.plugin` → `.infra`); a feature's `.plugins()` → `.units()`; the context key `$plugin` → `$unit`.
  - `UnitRole` is `'infra' | 'feature' | 'entrypoint'` (was `'feature' | 'driving'`, with infra unlabelled). Every mounted unit has a role, and the manifest shows it.
  - The builder checks the side: `.infra()` refuses an entrypoint, and `.entrypoints()` refuses an infra or feature unit, at compile time. An erased graph fails `configure()` with the new `ARKI_DOT_E033` (`DotLifecycleErrorCode.UnitOnWrongSide`).
  - OpenTelemetry attributes: `dot.plugin.*` → `dot.unit.*` and `dot.app.plugin.count` → `dot.app.unit.count`. Update dashboards and alerts that query them.
  - `dot explain --graph` groups the hexagon as `infra` / `features` / `entrypoints`.
  - Domain logic with no usecases is still a feature: `defineFeature('orders').needs({...}).provides({...}).entrypoints()`. The quickstart now teaches this shape.

  Not yet renamed: the manifest and diagnostics JSON keys (`plugins`, `plugin`, `registeringPlugin`). A follow-up renames them. `@arki/dot/plugin` and `plugin` stay as aliases of `@arki/dot/unit` and `infra` inside the monorepo until then, and will be removed before this ships.

  The adapters move to the new names and the new steps (`@arki/tanstack-start`'s `tanstackStart(...)` is now built with `entrypoint`, so it mounts only with `.entrypoints(...)`, as before).

  demo impact: drop-studio's and faultline's Dot code uses `plugin(...)` and `@arki/dot/plugin`; rename on their next upgrade.

- fcd8e65: `<DevTools />` now contains a failed load of its lazy panel. When the devtools chunk cannot be fetched (a proxy cut a large dependency short, a stale Vite optimize hash), it renders nothing and logs a warning on `arki:tanstack-start`. Before, the rejected `import()` reached the root route and the whole page stopped rendering.

  no docs impact: behaviour fix, no API change.
  no demo impact: dev-only component.

- 8bc688e: New `withForwardedProto(request)` on `@arki/tanstack-start/server`. Behind a TLS proxy (`X-Forwarded-Proto: https`), it rebuilds GET and HEAD requests with an `https:` URL, so a locale redirect built from `request.url` (Paraglide's `/` → `/ro`) keeps the browser on HTTPS. Other requests come back unchanged.

  no demo impact: server-entry helper with no demo surface.

- ff85471: Go to Definition works on mapped keys again. Handle maps (`unit.provides.x`, feature handles), `PolicyTree`, `SessionValues`, `CronPolicy.respond`, `ChartConfig.theme`, `Operations` and the oRPC utils tree now map `[K in keyof T as K & string]` instead of `[K in keyof T & string]`. The old form cut the link from each key back to its declaration, so the editor found no definition. Types are otherwise unchanged.
- 5d55e12: Docs only: README sections follow the library layout, and the package now ships `llms.txt`, an agent guide and `AGENTS.md`. No code change.
- Updated dependencies [2c57c1c]
- Updated dependencies [a83e735]
- Updated dependencies [a905468]
- Updated dependencies [f3c95a0]
- Updated dependencies [289ba73]
- Updated dependencies [d16933c]
- Updated dependencies [2c57c1c]
- Updated dependencies [a077b15]
- Updated dependencies [f43313b]
- Updated dependencies [d9d791f]
- Updated dependencies [5d55e12]
- Updated dependencies [ff85471]
- Updated dependencies [11c5bc2]
- Updated dependencies [792768a]
- Updated dependencies [440c75f]
- Updated dependencies [745a2c3]
- Updated dependencies [57e9b4b]
- Updated dependencies [c3e63ba]
- Updated dependencies [94a1ee6]
- Updated dependencies [e132ad3]
- Updated dependencies [2be84c9]
- Updated dependencies [49517e2]
- Updated dependencies [cac4bc6]
- Updated dependencies [2c57c1c]
- Updated dependencies [88daaeb]
- Updated dependencies [40e21b4]
- Updated dependencies [c1ed2a3]
- Updated dependencies [3468b2d]
- Updated dependencies [1a897f8]
- Updated dependencies [17e86d3]
  - @arki/schedule@0.1.0
  - @arki/dot@0.9.0

## 0.1.2

### Patch Changes

- Updated dependencies
  - @arki/ts@0.0.2
  - @arki/content@0.1.2
  - @arki/meter@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies
  - @arki/ts@1.0.0
  - @arki/content@0.1.1
