# Runtime support

The portable entries (`@arki/dot`, `@arki/dot/unit`, `@arki/dot/feature`, `@arki/dot/log`, `@arki/dot/test-harness`) run on Node, Bun, Deno, browsers and Hermes (React Native). The kernel reads `process`, `performance` and timers when your code calls it, never when the module loads. It falls back where the runtime has none: `hookSignals` hooks nothing without a `process`, and durations use `Date.now()` without `performance`.

The adapter entries need more.

| Entry | Needs | Why |
| --- | --- | --- |
| `@arki/dot/cli` and the `dot` command | Node 22.18+ or Bun | Reads files and spawns processes. Under Node it loads TypeScript apps whose relative imports have no extension ([details](./cli.md#typescript-apps-under-node)). |
| `@arki/dot/orpc` | the optional `@orpc/server` peer | Wraps oRPC procedures as actions. |
| `@arki/dot/vite` | Vite | A build plugin. |

The portable API itself passed on the Node version listed below. The `dot` command needs the newer Node above.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | n/a | - | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->
