# @arki/kv

## 0.7.1

### Patch Changes

- Updated dependencies [53c1f0a]
  - @arki/http@0.6.1

## 0.7.0

### Minor Changes

- f873b11: `KV` has three Redis stream methods: `streamAdd(key, value, { maxLength })` appends a JSON value and trims the stream to about `maxLength` entries; `streamAfter(key, afterId, schema, { limit })` reads the entries after an id; `streamLatest(key, schema, { limit })` reads the newest entries. Values are checked against the Standard Schema you pass. An entry that does not match is left out and its id is listed in `skipped`, so one bad entry cannot block a catch-up. Each method returns `KvUnavailable` or `KvCancelled` as a value, like the other commands. New types: `StreamAddOptions`, `StreamReadOptions`.

### Patch Changes

- Updated dependencies [6aa6f4e]
- Updated dependencies [3b124ee]
- Updated dependencies [2bdee2f]
  - @arki/http@0.6.0
  - @arki/dot@0.11.3

## 0.6.2

### Patch Changes

- 71bfe94: Creating a `KV` no longer opens a Redis connection: the rate-limiter client now connects on first use, as the docs promised.

  docs impact: README and `docs/agent-guide.md` describe the connection timing.
  no demo impact: no demo shows this.

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- 7aab7c5: Removed the unused `unstorage` dev dependency.

  no docs impact: not mentioned in docs.
  no demo impact: no demo shows this.

- 4864038: Runs on keyv 6 and `@keyv/redis` 6. `setIfNotExists` on Redis now builds its key with the store's own prefix, so a value it writes is found by `get`.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- Updated dependencies [b06a9aa]
- Updated dependencies [2a96ccf]
- Updated dependencies [766dc71]
- Updated dependencies [c5a3bf7]
- Updated dependencies [c0637e6]
- Updated dependencies [4864038]
- Updated dependencies [4864038]
- Updated dependencies [7aab7c5]
  - @arki/dot@0.11.2
  - @arki/http@0.5.2

## 0.6.1

### Patch Changes

- Updated dependencies [ef1e7b5]
- Updated dependencies [bbb6fb5]
- Updated dependencies [f74068b]
- Updated dependencies [a094fe4]
- Updated dependencies [843e6d3]
  - @arki/dot@0.11.1
  - @arki/http@0.5.1

## 0.6.0

### Minor Changes

- 2b44ad3: `redisResponseCache` (`@arki/kv/redis/idempotency`) now spans each call: `kv.idempotency.begin`,
  `kv.idempotency.finish` and `kv.idempotency.abandon`, counted in `kv.commands`. Every `kv.*` span now sets the
  `failure.code` attribute when a command returns a failure, like the other `@arki/*` packages (an attribute change,
  so minor). A broken OpenTelemetry SDK can no longer make a KV command throw: telemetry errors are swallowed. Keys,
  values, owners and responses are never recorded.

  no docs impact: README gains an Observability section; no API changed.
  no demo impact: no demo reads kv telemetry.

### Patch Changes

- 4f24c6d: Declares the engines it supports and documents them in the README.
- 7fc17aa: Span status now follows one rule. A returned failure always sets `failure.code`. It sets the span status to error only when `isFault(failure)` is true (status 500 or higher). An expected outcome (a 4xx, such as a missing record, a held lock or a declined card) leaves the status unset, so alerts on span errors fire only for faults. Thrown errors still set the error status. `@arki/env` and `@arki/schedule` now set `failure.code`, which they did not before. `@arki/payments` used to leave the status unset for every returned failure; a 5xx now sets error. `@arki/async`: `Cancelled` (499) no longer marks the span as an error.
- Updated dependencies [53d25f7]
- Updated dependencies [d5c71b1]
- Updated dependencies [4f24c6d]
- Updated dependencies [46e88d2]
- Updated dependencies [53d25f7]
- Updated dependencies [00e0373]
- Updated dependencies [5de1c76]
- Updated dependencies [7fc17aa]
- Updated dependencies [0464500]
  - @arki/dot@0.11.0
  - @arki/http@0.5.0

## 0.5.0

### Minor Changes

- 7c8ab60: `@arki/kv` data methods return typed failures instead of rejecting with the raw Redis error. `get` and `mget` take a schema (any Standard Schema) and return the checked value, `undefined` for a missing key, or `KvValueInvalid`. Every method returns `KvUnavailable` when Redis is down, slow (`commandTimeoutMs`, default 5000) or drops the reply, and `KvCancelled` when the `signal` option aborts; after a failed write the effect is unknown. `mset` now applies its TTL, and `setIfNotExists` writes the same stored format as `set`, so `get` reads it back. `close()` returns `KvCloseFailed` instead of logging to the console. TLS certificates for a `rediss://` URL are now verified; skipping the check needs `allowUnverifiedTls: true` (or `KV_ALLOW_UNVERIFIED_TLS`). A rate limiter made while Redis is not ready is listed in `degradedRateLimiters` and is rebuilt on Redis once the connection is ready. Every command runs under a `kv.<command>` span. The consumers follow: `@arki/admin` `ReceiptKV`, `@arki/embeddings` `kvCacheStore`, `@arki/geo` `GeocodingCache` and `@arki/mail` `QuotaStore`/`kvQuotaStore` take the new `get(key, schema)` and failure-returning methods; a cache or quota failure is logged and read as a miss.

  `@arki/kv` no longer exports `RateLimitExceededError`: nothing in kv threw it. `getRateLimiter(...).consume()` rejects with the limiter's own `RateLimiterRes`, which `@arki/kv` now re-exports; check it with `instanceof` and read `msBeforeNext`. `get` and `mget` now return a schema failure that is not a wrong shape (an async schema, a validator defect) as the failure itself; before, it was returned as if it were the stored value.

### Patch Changes

- Updated dependencies [fac706c]
- Updated dependencies [7be13e9]
  - @arki/dot@0.10.0
  - @arki/http@0.4.1

## 0.4.0

### Minor Changes

- 164e25a: Breaking changes, found by the T08 review.

  - TLS certificates are now verified for `rediss://` URLs. Before, every `rediss://` URL skipped the check. For a self-signed server you trust, pass `{ allowUnverifiedTls: true }` as the fourth argument of `new KV`, set `KV_ALLOW_UNVERIFIED_TLS=true`, or use the `allowUnverifiedTls` Dot option.
  - `KV.close()` now returns a `kv.close_failed` failure (`KvCloseFailed`) when a disconnect fails, instead of printing to the console and resolving. The Dot plugin throws it on dispose.
  - `@arki/kv/instance` no longer exports `kv`, which built a client when the module loaded. Call `createKVInstance()` once in your app.
  - `createKV` and `createRateLimitKV` throw `KVInitializationError` (`KV_INIT_E004`) when no URL is set, instead of a plain `Error`.
  - `setIfNotExists` now writes the same key and format as `set`, so `get` reads its value back. `mset` now applies its expiry to every pair.
  - The rate limiter fallback to memory is no longer silent: it logs a warning and lists the id in `KV.degradedRateLimiters`. A memory limiter is replaced by a Redis one on the next `getRateLimiter` call after Redis is ready. Before, the memory limiter stayed cached for good.
  - `setIfNotExists` and `publish` wait for the Redis connection instead of failing with a raw "Stream isn't writeable" error right after the client is made.
  - Every command runs in a `kv.<command>` span and counts in the `kv.commands` metric (new dependency `@opentelemetry/api`). Console output is replaced by `@arki/log`.

  No docs impact beyond the README and agent guide, updated here. No demo impact.

### Patch Changes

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

- 1e47612: `Lazy<T>` and `resolveLazy` move from `@arki/ts` to `@arki/dot/plugin` as `Deferred<T>` and `resolveDeferred`. They are the "value now, or a thunk the adapter calls at boot" shape that Dot adapters accept, and the old name clashed with Dot's own `Lazy<Value, Cleanup>` service handle. Behaviour is unchanged. `@arki/ts` no longer exports them; to upgrade, import `Deferred` and `resolveDeferred` from `@arki/dot/plugin`.

  `@arki/http` (`port`) and `@arki/kv` (`kv()`, `kv.optional()`) now type their deferred options as `Deferred<T>`, the same shape as before, and no longer depend on `@arki/ts`. `@arki/env` drops an `@arki/ts` dependency it never imported.

  demo impact: none (neither demo imports `Lazy` or `resolveLazy`).

- Updated dependencies [5d55e12]
- Updated dependencies [a905468]
- Updated dependencies [c36e614]
- Updated dependencies [b992897]
- Updated dependencies [289ba73]
- Updated dependencies [440c75f]
- Updated dependencies [c3e63ba]
- Updated dependencies [e132ad3]
- Updated dependencies [1e47612]
- Updated dependencies [49517e2]
- Updated dependencies [8944628]
- Updated dependencies [88daaeb]
- Updated dependencies [36b4da8]
- Updated dependencies [c1ed2a3]
- Updated dependencies [5d55e12]
- Updated dependencies [1a897f8]
- Updated dependencies [e80211d]
- Updated dependencies [17e86d3]
  - @arki/http@0.4.0
  - @arki/dot@0.9.0

## 0.3.0

### Minor Changes

- 3064b6a: Keep unresolved HTTP idempotency reservations until reconciliation and return precise canonical cache failures. Replay retention starts at confirmed persistence; all bounded responses, including error statuses, are stored. Oversized requests are refused before execution, and unreplayable responses retain their reservation.

  ResponseCache.begin no longer accepts a TTL; finish requires it. Postgres/Redis adapters confirm ownership and preserve unresolved claims; Journal pruning respects their lifecycle. Coordinate writer upgrades and reconcile legacy expiring reservations. See @arki/http/docs/upgrade-idempotency.md.

- 536d17d: Idempotency keys on HTTP and oRPC. `@arki/http/idempotency` adds `idempotent({ cache, scope, routes, ttl, ... })`, a middleware that runs a listed request once per `Idempotency-Key` and replays the stored response (status, body, allowlisted headers) on a repeat. `@arki/journal/http` stores responses on `journal_receipts`, and `@arki/kv/redis/idempotency` on Redis. `@arki/journal/orpc` adds `idempotent()`, which turns the header into receipt keys for every command of a procedure, and `journal.bind` takes `keyPerCommand`.

  Migration: `journal_receipts` gains three nullable columns, `owner`, `expires_at` and `response`. Run `drizzle-kit generate` and apply the migration before using `@arki/journal/http`. Existing command receipts are unchanged. New error codes `ARKI_HTTP_E410`, `E411`, `E412`.

- f2e9f69: Breaking: `defineEnv` now validates in every environment. `CI` and `lint` runs no longer skip validation. The only implicit opt-out is `SKIP_ENV_VALIDATION=1` (exactly `1`); set it only in build stages that run without secrets. `options.skipValidation` still overrides it. The `@arki/env/dot` plugin now validates at boot and fails with `ARKI_ENV_PLUGIN_E001` (new `ENV_PLUGIN_ERROR_CODES`), and `EnvServices['env']` is derived from `defineEnv` without a cast.

### Patch Changes

- 5e4c630: `transactions(handle)` takes the feature's database handle instead of a type argument: `transactions(database.provides.db)` replaces `transactions<Db>()`. The database and transaction types are read off the handle, and `.infra()` refuses a feature whose `db` need is another database's handle (compile error; `E026` at runtime). `db()` keeps its plugin name in the type (`Plugin<…, 'db'>`), `dbMigrations()` and `kv()` return what `plugin()` infers, so their handles carry `provider: 'db' | 'db-migrations' | 'kv'` instead of `string` and the feature builder's identity checks apply around them. Library plugins that need an app handle take it as a parameter, like `transactions(handle)`; a feature's own infra plugins may name handles directly in `needs` (the `arki-feature-layers/infra-runtime-imports` lint now allows the imports and bans only a plugin's own `feature.ts`, `usecases/` and `entrypoints/`).
- 2c0b668: Make failure the acyclic validation foundation. Schema parsing now returns exact typed validation failures, and failure revival returns typed protocol/validator defects instead of throwing. Add validated versioned JSON envelopes; retain legacy envelope reads while rejecting non-JSON data and changing output transforms. oRPC error maps validate output-only wire data.

  Migrate consumers to check failures, propagate them through Journal event/write/replay and queue/mail operations, and use explicit exception bridges at foreign callbacks. Journal rejects invalid event entries before inserting them. See `@arki/failure/docs/upgrade-typed-validation.md` for breaking API and stored-data migration details.

- 0c73d42: `kv.optional(options)` in `@arki/kv/dot`: the same plugin as `kv()` for apps where Redis is optional. With no URL it publishes `kv` as `null` and opens no client instead of failing boot; with a URL it opens the same client, and `dispose` closes it. The published type is `KV | null`. Both variants also take `probe: true` (with `probeTimeoutMs`, default 5000): a set/get/delete round trip at boot, so a bad or unreachable URL fails boot with `ARKI_KV_PLUGIN_E002` instead of the first request. `kv()` without `probe` behaves as before.
- 5bc6390: `kv()` publishes through a `provides` factory, so `cache.provides.kv` is a typed handle before boot (`@arki/dot` plugin handles).
- cbefc52: Dot plugins no longer pass a hard-coded `version` (the field was removed from `@arki/dot`).
- 953991a: Docs standard: new `AGENTS.md`, `llms.txt` and agent guide, a README in the standard section order with `Limits`, `Failure behaviour` and a compiled quick start, and `@fix` and `@verify` tags on every error code. The docs now ship in the package.

  no demo impact: documentation and doc-example changes only, runtime behaviour unchanged

- Updated dependencies [cbefc52]
- Updated dependencies [5d05b9c]
- Updated dependencies [8e55924]
- Updated dependencies [ddcc363]
- Updated dependencies [47d296b]
- Updated dependencies [f56ab9f]
- Updated dependencies [232d3e8]
- Updated dependencies [3064b6a]
- Updated dependencies [af3d5a1]
- Updated dependencies [28cd943]
- Updated dependencies [932c9e4]
- Updated dependencies [966efcd]
- Updated dependencies [953991a]
- Updated dependencies [f6a15d0]
- Updated dependencies [2c0b668]
- Updated dependencies [49a339e]
- Updated dependencies [536d17d]
- Updated dependencies [d11c9fb]
- Updated dependencies [ee69f29]
- Updated dependencies [b9d0a86]
- Updated dependencies [fce3e8c]
- Updated dependencies [a1d4ee6]
- Updated dependencies [5bc6390]
- Updated dependencies [00519da]
  - @arki/http@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies [0e2ed57]
  - @arki/contracts@0.1.0
  - @arki/dot@0.6.1
  - @arki/env@0.0.11

## 0.2.0

### Minor Changes

- 9fa13ce: Dot plugin error codes join the `ARKI_` scheme: `KV_PLUGIN_E001` is now `ARKI_KV_PLUGIN_E001`, `DB_PLUGIN_E001` is `ARKI_DB_PLUGIN_E001` and `JOURNAL_PLUGIN_E001` is `ARKI_JOURNAL_PLUGIN_E001`. Code that matches on the old strings must update; the `*_PLUGIN_ERROR_CODES` constants carry the new values. The kv and db `docsUrl` slugs follow the codes. `@arki/dot` documents `ARKI_<PKG>_PLUGIN_E<NNN>` as the recommended prefix.

### Patch Changes

- Updated dependencies [228b4f5]
- Updated dependencies [9fa13ce]
  - @arki/dot@0.6.0
  - @arki/env@0.0.10

## 0.1.8

### Patch Changes

- 0fac2e0: `getRateLimiter(id, options)` finds its cached limiter faster. Limiters are now kept per id, and options that hold only plain values are compared field by field instead of being turned into JSON on every call. Which limiter you get back is unchanged: the same id and options that serialise to the same JSON still share one limiter.
- Updated dependencies [0685dfa]
- Updated dependencies
- Updated dependencies [91efd52]
- Updated dependencies [2854df5]
  - @arki/dot@0.5.0
  - @arki/env@0.0.9
  - @arki/log@0.1.0

## 0.1.7

### Patch Changes

- Dependency refresh: `ioredis` ^5.11.1, `rate-limiter-flexible` ^9.1.1, `@t3-oss/env-core` ^0.13.11, `zod` 4.6.5; internal `@arki/*` pins updated. No API changes.

## 0.1.6

### Patch Changes

- Lazy primitives family + client-surface hardening.

  - `@arki/ts`: new `once()` (zero-arg memo; memoizes `undefined`, sync throws retry, promises shared), hardened `lazyObject()` (`set`/`deleteProperty`/`getPrototypeOf` traps — writes land on the real instance, `instanceof` answers truthfully), new `Lazy<T>`/`resolveLazy` deferred-config vocabulary, and a `./testing` entry with `expectImportPure()` (subprocess import-purity harness).
  - `@arki/env`: `defineEnv` now delegates its lazy proxy to `lazyObject` (single trap implementation).
  - `@arki/kv`: `kv()` accepts a whole-options thunk — `kv(() => ({ url: env.REDIS_URL }))` — keeping declarations import-pure; per-field `url` thunk kept for compatibility.
  - `@arki/http`: `port` adopts `Lazy<number>`; documented why `bundles`/`features` tokens cannot defer (declaration-time wiring).
  - `@arki/contracts`: `browser` exports condition serves a zod-only build (no `drizzle-orm`) to client bundlers; table wrappers are node-only and fail loudly at bundle time from browser code.
  - `@arki/db` / `@arki/event-sourcing`: republished to align the `@arki/dot` peer range with 0.4.0.

- Updated dependencies
- Updated dependencies
  - @arki/dot@0.4.0
  - @arki/ts@0.0.3
  - @arki/env@1.0.0
  - @arki/contracts@0.0.3

## 0.1.5

### Patch Changes

- Updated dependencies [4b1c59f]
  - @arki/dot@0.3.0
  - @arki/env@1.0.0

## 0.1.4

### Patch Changes

- Updated dependencies [48a8733]
  - @arki/dot@0.2.0
  - @arki/env@0.0.5

## 0.1.3

### Patch Changes

- Updated dependencies [9871fce]
  - @arki/dot@0.1.3
  - @arki/env@0.0.4

## 0.1.2

### Patch Changes

- Ship TypeScript source in the npm tarball (`src/**` added to `files`). npm installs and the read-only GitHub mirrors now carry the original `.ts` source alongside compiled `dist/` — better debuggability on the experimental track. No runtime changes.
- Updated dependencies
  - @arki/contracts@0.0.2
  - @arki/log@0.0.2
  - @arki/env@0.0.3
  - @arki/dot@0.1.2

## 0.1.1

### Patch Changes

- DOT v2 pip contract — typed dependency injection (BREAKING on the experimental track).

  `pip()` replaces `defineDotPip`: pips declare consumed services as `needs` shapes of type witnesses (`service<T>()` app-local, `token<T>()('key')` cross-package) and hooks destructure them fully typed; provides are inferred from `boot`'s return value. `.use()` is compile-time guarded (unsatisfied needs, type mismatches, wire-key collisions fail at the call site). Declaration order is boot order — the topological sort and name-based `dependencies` are gone; manifest dependency edges are observed from actual wiring. `rename(pip, map, name?)` is the multi-instance primitive, replacing the adapters' silent last-writer-wins `name` options. `lazy(init, { dispose? })` defers expensive opens behind a memoized single-flight `Lazy<T>` handle the kernel auto-disposes; `service.lazy<T>()` lifts eager or lazy providers into a uniform handle. The four `/dot` adapters (`@arki/env`, `@arki/kv`, `@arki/db`, `@arki/event-sourcing`) are migrated to the new contract.

- Updated dependencies
  - @arki/dot@0.1.1
  - @arki/env@0.0.2

## 0.1.0

### Initial release

- First public publication on npm (experimental track) — 2026-05-21.

  **`@arki/kv`** is the key-value store adapter for the ARKI kernel — the Wave 3 infrastructure layer that plugs into `@arki/dot` via the pip-and-adapter contract. It provides:

  - **Pluggable backend** — embedded (in-memory + on-disk) or remote (Redis/Upstash) drivers
  - **DOT lifecycle integration** — registers as a `cache` pip, contributing to `DotAppManifest.cache` + `DotDiagnosticsSnapshot.cache`
  - **Typed key+value operations** — `get`, `set`, `delete`, `scan` with Zod-validated payloads

  **Why `0.1.x`, not `0.0.x`**: same rationale as `@arki/dot` — adapter layer, experimental but past first integration. `0.1.x` signals "kernel-tier component" without claiming API stability.

  **Dependencies** (all live on npm at `0.0.1`):

  - `@arki/contracts` `0.0.1`
  - `@arki/log` `0.0.1`

  **Peer dependencies**:

  - `@arki/dot` `^0.1.0`

  Ships together with `@arki/dot@0.1.0`, `@arki/db@0.1.0`, and `@arki/event-sourcing@0.1.0`.
