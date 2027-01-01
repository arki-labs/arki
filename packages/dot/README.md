# @arki/dot

> Compose an app from typed units. The compiler checks the wiring. The kernel boots the units in declaration order and disposes them in reverse.

Dot lets you build a Node, Bun or Deno app from small units (a database, a mailer, a worker). Each unit says what it needs and what it provides. The compiler checks the wiring, and Dot starts and stops the units in a safe order.

Use it when several packages each bring a service with its own setup and teardown. A "unit" is one such piece. Its `needs` and `provides` are typed.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Features as a chain](#features-as-a-chain)
- [Steps and arounds](#steps-and-arounds)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)
- [Documentation](#documentation)

## Install

Start a new app. This installs nothing first, and it runs the `dot` command from this package:

```sh
bunx @arki/dot new pizzeria
# or
npx @arki/dot new pizzeria
```

Write `@arki/dot`, not plain `dot`. `npx dot` fetches a different npm package with that name.

Add Dot to an existing project:

```sh
bun add @arki/dot @arki/failure
# or
npm install @arki/dot @arki/failure
```

The `dot` command ships in the same package. After you install it, `bunx dot explain` and `npx dot explain` work. The optional peers are `@orpc/server` (for `@arki/dot/orpc`) and `vite` (for `@arki/dot/vite`).

## Quick start

```ts run
import { defineApp, infra } from '@arki/dot';
import { isFailure } from '@arki/failure';

const database = infra({
  name: 'database',
  provides: {
    // One factory per key. It may be async.
    db: async () => ({ query: async (sql: string) => [sql], close: async () => {} }),
  },
  async dispose({ db }) {
    await db.close();
  },
});

const orders = infra({
  name: 'orders',
  needs: { db: database.provides.db }, // a typed handle
  provides: {
    orders: ({ db }) => ({ count: () => db.query('select count(*) from orders') }),
  },
});

// Providers go before the units that need them. The compiler enforces it.
const app = await defineApp('pizzeria').infra(database, orders).start();
if (isFailure(app)) throw new Error(app.code);

console.log(app.manifest.plugins.map(p => p.name).join(' -> ')); // database -> orders
await app.stop();
await app.dispose();
```

A unit can also have hooks. In order they are `configure` (check config, no I/O), `boot` (open things), `start` (begin work), `stop` and `dispose`. There is no registry, no decorator and no reflection. The `needs` shape is the injection contract. The `provides` factories are the provision contract.

The [Quickstart](./docs/quickstart.md) builds a small app step by step, breaks it on purpose, and reads the error with `dot explain` and `dot doctor`.

## When not to use this

- **You need a web server or a router.** Dot composes services. Serve HTTP with TanStack Start, Hono or oRPC, and mount the server as a unit.
- **You want units loaded from disk or from config.** Dot never auto-loads. The app is the `.infra()` chain that the compiler reads.
- **The program has one or two services.** A function with `try`/`finally` is shorter.
- **You need a scope per request.** Dot has one service graph per app. Keep per-request values in your router's context.

## Runtime support

The portable entries run on Node, Bun, Deno, browsers and Hermes. The `dot` command needs Node 22.18+ or Bun. See [Runtime support](./docs/runtimes.md) for the full table.

## Common tasks

Each task below links to the page that has the full, runnable example.

1. **Make a new app.** Run `bunx @arki/dot new pizzeria` (or `npx @arki/dot new pizzeria`). Add `--template minimal` for the smallest app. See [The `dot` command](./docs/cli.md).
2. **See the wiring.** Run `dot explain --app ./src/app.ts` to print the unit graph without booting anything. Run `dot doctor --app ./src/app.ts` to boot, check and dispose the app. See [Diagnostics](./docs/diagnostics.md).
3. **Test a unit.** Use `testUnit` or `testApp` from `@arki/dot/test-harness` with fakes. See [Testing units](./docs/testing.md).
4. **Read an error code.** See [Errors and codes](./docs/errors.md).

## Features as a chain

A feature groups your domain logic. It is one chain, and each step sees only what is above it:

```text
defineFeature('orders').needs(…).infra(…).usecases(…).provides(…).entrypoints(…)
```

The full chain is `needs`, `infra`, `domainServices`, `features`, `usecases`, `provides`, `entrypoints`. `domainServices` and `features` are optional. A domain service is logic with dependencies that two or more usecases share. `provides` sees only `{ usecases }`. Entrypoints see usecases, request keys and needs marked `entrypointOnly(...)`. See [Dependency injection](./docs/di.md#features-as-a-chain-definefeature).

## Steps and arounds

A step and an around are plain functions, written once. A step reads the context and returns keys to add, or a failure to refuse the call. An around wraps everything declared after it, for a transaction or a retry. Each transport attaches them with its own `step()` and `around()`: `@arki/dot/orpc`, `@arki/http`, `@arki/queue`, or `with: [...]` on schedules and CLI commands.

```ts
import { os } from '@orpc/server';

import { around, step } from '@arki/dot/orpc';
import { defineFailure } from '@arki/failure';
import { errorMap } from '@arki/failure/orpc';

type Db = { transaction<T>(work: () => Promise<T>): Promise<T> };
const SignInRequired = defineFailure('shop.sign_in_required', { status: 401 });

const authed = (ctx: { readonly userId: string | null }) =>
  ctx.userId === null ? SignInRequired() : { userId: ctx.userId };
const inTransaction = <T>(ctx: { readonly db: Db }, next: () => Promise<T>) => ctx.db.transaction(next);

export const refund = os
  .$context<{ userId: string | null; db: Db }>()
  .errors(errorMap(SignInRequired)) // drop this line and `.use(step(authed))` does not compile
  .use(step(authed))
  .use(around(inTransaction))
  .handler(({ context }) => ({ refundedBy: context.userId }));
```

A refusal is the declared `ORPCError` here, an error envelope on HTTP, a job outcome on the queue. `logHandlers()` and `reportErrors({ report })` in `defineApp(name, { observers })` watch every handler Dot mounts. See [Steps and arounds](./docs/middleware.md).

## Failure behaviour

A bug or bad declaration can throw. Every managed phase (`configure`, `boot`, `start`, `stop`, `dispose`) returns a typed `@arki/failure` value instead. Check `isFailure(...)` before you read the result. Unknown exceptions become `failure.unexpected_defect`, and its `cause` keeps the kernel error with its dotted `dot.*` code.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| Unit wiring (`DotLifecycleError`) | `dot.boot_failed`, `dot.unsatisfied_need`, `dot.provider_mounted_later`, `dot.hook_timeout`, ... (one per case) | A hook threw, a need has no provider, a provider is mounted late, a key is used twice, or a hook timed out. | Read the message. It names the unit and the fix. |
| Feature declaration (`FeatureError`) | `dot.duplicate_router_key`, `dot.missing_slices`, `dot.missing_capability`, ... (one per case) | Two routers, repos or slices share a key, or a feature is missing a part. | Rename the key or add the missing part. |
| Manifest (`DotManifestError`) | `dot.manifest_not_json` | Manifest data is not plain JSON. | Pass plain JSON only. |
| Vite build (`DotUnitError`) | `dot.vite_build_failed` (Vite moves it to `pluginCode`) | `dotVite` could not describe the app in `vite build`. `cause` is the Dot failure. | Read `cause.code` and fix that failure. |
| Action refused | `dot.action_not_exposed`, `dot.action_principal_required`, `dot.action_approval_required` | The adapter or caller is not allowed to run the action. | Use a declared binding, and attest the principal or approval at the adapter. |
| App runtime | `dot.runtime_replaced`, `dot.runtime_release_failed`, `dot.lazy_closed`, `dot.preflight_failed` | A hot update replaced the runtime, a lazy handle outlived its owner, or preflight failed. | Use the current module or a live owner. Preflight exits `3`. |
| `dot` command | `dot.app_not_found`, `dot.doctor_failed`, `dot.target_not_empty`, `dot.write_failed`, ... | A command could not finish. | Read `error.message`. Exit codes: `0` ok, `1` bug, `2` usage, `3` returned failure. |

Match on `code`. Every code Dot gives you is dotted (`dot.*`): on a returned failure, in the `dot` command's JSON output, on a thrown kernel error and on a diagnostic issue. A kernel message also starts with a search id such as `[ARKI_DOT_E020]`. Use it to find the docs entry; never compare it in code. The [full list, one row per code](./docs/errors.md), says what each means and how to fix it.

## Limits

- **`configure` is synchronous.** A `configure` that returns a Promise fails
  with `dot.configure_async`, even when the Promise is already resolved. Do async
  work in `boot` or in a `provides` factory.
- **Declaration order is boot order.** Nothing sorts the units for you.
  `.infra(orders, database)`, where `orders` needs `database`, is a compile
  error. With the types erased (plain JavaScript, or Bun running a file
  without a type check) it is `dot.provider_mounted_later` at `configure`. The
  [Quickstart](./docs/quickstart.md) shows both.
- **One copy of each unit.** `.infra(cache, cache)` is `dot.duplicate_unit`.
  A second copy needs `rename`.
- **One logging unit per app.** A second one is `dot.duplicate_logging`.
- **No hook watchdog by default.** A hook that never settles hangs the app
  until you pass `hookTimeoutMs`. With it, the slow hook fails with
  `dot.hook_timeout`.
- **`dot doctor` never calls `start`.** Workers and servers that begin in
  `start` are not checked by it. Test them in your app's tests.
- **Lists are checked up to 1024 units.** An `.infra()`, `.features()` or `.entrypoints()` list
  with more entries is a compile error.
- **Manifest data is plain JSON.** Functions, `Date`s, `Map`s and cycles in
  action or contract `meta` fail with `dot.action_meta_not_json`, `dot.rpc_meta_not_json` or
  `dot.manifest_not_json`.

For spans and metrics, see [Observability](./docs/observability.md). Benchmarks against a plain container are in [Benchmarks](./docs/benchmarks.md).

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/dot` | `defineApp`, `infra`, `entrypoint`, `service`, `token`, `lazy`, `rename`, `hookSignals`, `reportErrors`, `logHandlers`, the errors and the manifest types. |
| `@arki/dot/unit` | The unit author's surface: `infra`, `entrypoint`, handles, tokens, `rename` and the contract types. |
| `@arki/dot/plugin` | The old name of `@arki/dot/unit`. It is deprecated. Use `@arki/dot/unit`. |
| `@arki/dot/env` | An `env` unit that validates your environment variables at boot, built on `@arki/env`. |
| `@arki/dot/feature` | `defineFeature`, `routerFor`, `entrypointOnly` and the services bag for domain modules. |
| `@arki/dot/orpc` | `rpcFor`, `rpc`, `step`, `around`, `needsMiddleware`. Needs the optional peer `@orpc/server`. |
| `@arki/dot/log` | `log()`, the logging unit. Mount it first. |
| `@arki/dot/runtime` | `createAppRuntime`: one started app per server process, safe under Vite hot updates. |
| `@arki/dot/test-harness` | `testUnit`, `testApp`, `bootTestApp`, `fake`. |
| `@arki/dot/action` | Browser-safe `action`, canonical execution failures and exposure policy. |
| `@arki/dot/execute` | Server `bindAction`: `run` validates raw values; `handle` reuses native parsing. |
| `@arki/dot/telemetry` | `telemetryFor`: spans, events, metrics and correlated logs for one unit. |
| `@arki/dot/cli` | `program` (the `dot` command), `runExplain`, `runDoctor`, `runNew`, `runDev` and the `dot.*` failures. |
| `@arki/dot/vite` | `dotVite`: a Vite plugin that checks your app while Vite builds. See [The Vite plugin](./docs/vite.md). |

See [Ownership](./docs/ownership.md) for resource descriptors, children, lazy retries and cancellation.

## Documentation

Start with [Principles](./docs/principles.md): five rules every API and error is measured against. Then pick the page for your task. The full index is [docs/README.md](./docs/README.md).

| Page                                                   | Read it to                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------------- |
| [Quickstart](./docs/quickstart.md)                     | build an app, break it, and read the error.                         |
| [Dependency injection](./docs/di.md)                   | wire needs and provides, tokens, `rename`, lazy services, features. |
| [Steps and arounds](./docs/middleware.md)              | wrap a handler once (auth, a transaction) for every transport.      |
| [A complex setup](./docs/complex-setup.md)             | see a many-unit app and the order it boots in.                    |
| [Testing units](./docs/testing.md)                   | test a unit against fakes, or several units together.           |
| [Logging, shutdown and timeouts](./docs/operations.md) | run an app under a process manager.                                 |
| [The `dot` command](./docs/cli.md)                     | use `dot new`, `dot explain`, `dot doctor` and `dot dev`.           |
| [Unit authoring](./docs/unit-authoring.md)         | write a unit.                                                     |
| [Lifecycle](./docs/lifecycle.md)                       | learn the five hooks and their failure rules.                       |
| [Diagnostics](./docs/diagnostics.md)                   | read `app.manifest` and `app.diagnostics`.                          |
| [Observability](./docs/observability.md)               | export traces and metrics with OpenTelemetry.                       |
| [Adapter authoring](./docs/adapter-authoring.md)       | expose your package as a `./dot` unit.                            |
| [Deploy an app](./docs/recipes/deploy.md)              | ship a generated app in a container.                                |
| [Upgrade typed phases](./docs/upgrade-phases.md)       | handle inferred phase failures and supervised usecases.             |
| [Upgrade Dot](./docs/recipes/upgrade.md)               | move to a new version and check the app still boots.                |
| [Agent guide](./docs/agent-guide.md)                   | let a coding agent inspect and change an app.                       |
| [Errors and codes](./docs/errors.md) | find what an error code means. |
| [Runtime support](./docs/runtimes.md) | check which runtimes and Node versions work. |
| [Benchmarks](./docs/benchmarks.md) | see what the lifecycle costs next to a plain container. |
| [Action boundaries](./docs/actions.md) | expose an action to a transport, and upgrade from [older boundaries](./docs/upgrade-actions.md). |

Agents start at [`llms.txt`](./llms.txt).

## Support

Report bugs and ask questions at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Include the output of `dot doctor --json` and the `code` of the error you saw. Changes are listed in [CHANGELOG.md](./CHANGELOG.md).

## License

MIT. See [LICENSE](./LICENSE).
