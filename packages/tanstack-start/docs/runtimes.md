# Runtime support

The entries are split by where they run, as the `exports` map says.

| Runs in           | Entries                                                                                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| browser           | `.`, `./router`, `./orpc/client`, `./orpc/query`, `./scripts`, `./error`, `./devtools`, `./error-reporting/client`, `./error-reporting/browser`, `./pwa/sw`, `./pwa/client` |
| Node server       | `./config`, `./server`, `./dot`, `./orpc/server`, `./error-reporting/server`, `./server-error-overlay`                                                                      |
| build time (Vite) | `./vite`, `./pwa`                                                                                                                                                           |
| anywhere          | `./error-reporting/bridge`                                                                                                                                                  |

`./error`, `./devtools` and `./pwa/sw` load only inside a bundler or a service worker. `package.json` lists them in `arki.bundlerOnly`, so the release smoke checks them with a Vite build, not a plain Node import. The root entry does not re-export `RootErrorComponent` or `DevTools`, so `@arki/tanstack-start` imports in plain Node. Import them from `./error` and `./devtools`.

The devtools render nothing in production. `useKeysetQuery` and `useOptimisticMutation` need React and TanStack Query.

<!-- runtimes:start -->

| Runtime | Result | Version tested | Date (UTC) |
| ------- | ------ | -------------- | ---------- |
| node    | pass   | v22.13.1       | 2026-11-05 |
| bun     | pass   | 1.4.2          | 2026-11-05 |
| deno    | pass   | 2.9.8          | 2026-11-05 |
| browser | n/a    | -              | 2026-11-05 |
| hermes  | n/a    | -              | 2026-11-05 |

- `./error` runs on node, bun, deno, bundled (bundler-only entry) (`scripts/smoke/error.mjs`).

<!-- runtimes:end -->
