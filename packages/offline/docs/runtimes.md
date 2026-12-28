# Runtime support: @arki/offline

`@arki/offline/collections` runs on every engine, Hermes (React Native) included, once the app installs a random source (see [React Native](guide.md#react-native)). `./query`, `./mutations`, `./preset`, `./status` and `./devtools` run on Node, Bun, Deno and browsers, not Hermes: they store to IndexedDB, listen to browser `online`/`offline` events, or render DOM elements, and React Native has none of these. `@arki/offline/orpc` runs on Node, Bun, Deno and browsers, not Hermes: oRPC needs Web Streams (`TransformStream`), which React Native lacks. `@arki/offline/pwa` runs in browsers only: Workbox reads the worker global `self`.

The Hermes leg sets the globals React Native sets before it imports `./collections`: `window` and `self` are the global object, and `navigator` is `{ product: 'ReactNative' }`, with no `onLine` and no events. So a guard that takes `window` for a browser fails there as it would in an app.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | pass | V1 250829098.0.17 | 2026-11-05 |

- `./devtools` runs on node, bun, deno, browser (`scripts/smoke/devtools.mjs`).
- `./mutations` runs on node, bun, deno, browser (`scripts/smoke/mutations.mjs`).
- `./orpc` runs on node, bun, deno, browser (`scripts/smoke/orpc.mjs`).
- `./preset` runs on node, bun, deno, browser (`scripts/smoke/preset.mjs`).
- `./pwa` runs on browser, bundled (bundler-only entry) (`scripts/smoke/pwa.mjs`).
- `./query` runs on node, bun, deno, browser (`scripts/smoke/query.mjs`).
- `./server` runs on node, bun, deno (`scripts/smoke/server.mjs`).
- `./status` runs on node, bun, deno, browser (`scripts/smoke/status.mjs`).
<!-- runtimes:end -->

