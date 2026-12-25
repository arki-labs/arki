# @arki/testing

## 0.6.0

### Minor Changes

- f4e6c59: `postgres({ startupTimeoutMs })` sets how long the Postgres container may take to pass its health check. The default stays 120 000 ms (Testcontainers' default); a heavily loaded machine can pass a longer wait instead of failing the whole run.

### Patch Changes

- 29a3aa4: Each e2e worker process now gets its own database. The name used Playwright's `parallelIndex`, a slot that a replacement worker reuses after a failed test. The replacement often started before the old worker had dropped its database, so it failed with `database "w<N>_<run>" already exists`, and every later worker in that slot failed the same way. One real failure could turn into hundreds. The name now uses `workerIndex`, which is unique for each worker process in a run.

  no docs impact: the README does not name the per-worker database.
  no demo impact: no demo runs the e2e fixtures.

## 0.5.0

### Minor Changes

- 378c243: The shared test containers now reach Vitest workers. `setupGlobalTestContainers` puts their addresses in `process.env` (`ARKI_TEST_POSTGRES_URL`, `ARKI_TEST_REDIS_URL`) instead of on `globalThis`, which worker processes never see; `POSTGRES_GLOBAL_KEY` and `REDIS_GLOBAL_KEY` are replaced by `POSTGRES_URL_ENV_KEY` and `REDIS_URL_ENV_KEY`. Before, every test file started its own Postgres and Redis. The integration tester gives each test file its own database and Redis namespace in the shared containers, so files stay as isolated as before.
- 4864038: `msw` is a peer dependency for `@arki/testing/msw`. Its range is now `^3.0.13`. `setupMswServer` keeps its options: `onUnhandledRequest` still takes `error`, `warn` or `bypass` and is passed to msw 3 as `onUnhandledFrame`. The re-exported `http`, `HttpResponse`, `delay` and `passthrough` now come from msw 3. Upgrade steps: `docs/upgrades/0.4.1-to-0.5.0.md`.

  no docs impact: the upgrade guide is the docs change.
  no demo impact: demos pick up the new versions from the catalog.

### Patch Changes

- 2a96ccf: Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.
- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

## 0.4.1

### Patch Changes

- a094fe4: Stop publishing type-test files (`src/**/*.test-d.ts`). The `!src/**/*.test.*` exclude does not match them, because the name is `.test-d.ts`, not `.test.ts`.

  no docs impact: only the published file list in package.json changed.
  no demo impact: no runtime file changed, only what the package ships.

## 0.4.0

### Minor Changes

- 053a5b7: New entry `@arki/testing/otel` with `captureSpans()`. It installs an in-memory tracer provider and meter
  provider as the OpenTelemetry globals for one test (plus an `AsyncLocalStorage` context manager when none
  is registered) and returns `finished`, `named(name)`, `childrenOf(span)`, `collectMetrics()`, `reset()`
  and `[Symbol.dispose]`, so `using spans = captureSpans()` restores the earlier providers. Each captured
  span carries its finished `parent`. `@opentelemetry/sdk-trace-base` and `@opentelemetry/sdk-metrics` are
  new dependencies; `@opentelemetry/api` is an optional peer.

  Docs: `docs/otel.md`, README public imports, failure and limits lines, agent guide task.
  no demo impact: test tooling, no demo uses it.

- 2eac7d2: `IntegrationTester`, `initTester` and their types moved to `@arki/auth`. The entries `@arki/testing/server/integration-tester` and `@arki/testing/server/tester-builder` are gone: import every name from `@arki/auth/testing/integration-tester` instead. The names and types are unchanged, so only the import path changes. `@arki/testing` no longer depends on `@arki/auth` in any form (it was a dev dependency and an optional peer), which breaks the package cycle `@arki/testing -> @arki/auth -> @arki/mail -> @arki/journal -> @arki/admin -> @arki/testing`. `@arki/db` and `@arki/kv` are no longer dependencies; only the moved code used them.

  Docs: README `## Public imports`, `docs/agent-guide.md`; the integration tester guide moved to `@arki/auth` (`docs/integration-tester.md`).

- 9d345d6: Unknown values are checked by schemas (A-39), and numbers the helpers cannot honour are the invariant failure `ARKI_FAILURE_E008` before any work runs.

  - `isTimestamp`, `assertTimestamps`, `assertPaginationValid`, `assertDeepPartialMatch`, `assertArraySorted`, the stack manifest and the Ollama answer shapes use zod schemas. New type `PaginatedResponse` (what `assertPaginationValid` narrows to); `Timestamp`, `Verdict` and `CheckedClaim` are now inferred from their schemas (same shape; `Verdict` and `CheckedClaim` fields are no longer `readonly`).
  - `assertPaginationValid` now checks `total`, `nextCursor` and `hasMore` types whenever they are present. `assertArraySorted` refuses `NaN` and an `Invalid Date` key instead of passing.
  - `epochNanoseconds` / `epochMilliseconds` of an `Invalid Date` throw the invariant failure (was a raw `RangeError` from `BigInt(NaN)`).
  - Invariant failure for: `createMany` count not a whole number ≥ 0; `measurePerformance`, `assertPerformance` and the tracker's `measure` `maxMs` not finite ≥ 0; `benchmarkQuery` / `comparePerformance` iterations not a whole number ≥ 1, and `comparePerformance` with no operations (was a raw `TypeError`); `assertTimestampRecent` `withinSeconds` not finite ≥ 0; `createJudge` / `createEmbedder` `timeoutMs` not a whole number from 1 to 2^31 - 1, `seed` not whole, `maxTokens` not ≥ 1 (a bad timeout read as `OllamaUnavailable`); `mailbox().waitFor` `timeoutMs` not finite ≥ 0; `dumpTable` `limit` not a whole number ≥ 0.
  - `e2eTest` `cron.run` reports a failed status as `CRON_FAILED` before reading the body, and a body that is not JSON as `CRON_BAD_BODY` (was a raw `SyntaxError`).

- 09b7f91: `@arki/testing` renames five export entries so the layers check treats them as adapter entries. Only the import path changes. Every exported name stays the same.

  - `@arki/testing/e2e` is now `@arki/testing/playwright`.
  - `@arki/testing/ai/playwright` is now `@arki/testing/playwright/ai`.
  - `@arki/testing/services/mailpit` is now `@arki/testing/containers/mailpit`.
  - `@arki/testing/services/postgres` is now `@arki/testing/containers/postgres`.
  - `@arki/testing/services/redis` is now `@arki/testing/containers/redis`.

### Patch Changes

- 4f24c6d: Declares the engines it supports and documents them in the README.
- f367180: `mailbox()` checks Mailpit's answers against a Zod schema and throws "Mailpit answered ... with an unexpected shape" when a field it reads has the wrong type, instead of passing the wrong shape on as mail. `zod` moves from a dev dependency to a dependency.
- 4f24c6d: Each package README now records what it instruments, including why these packages need no spans.
- 7035f16: `logState`, a debug context's `state` and the `assertDeepPartialMatch` mismatch message never throw on the value they show: a bigint prints as `12n` and a circular value as its tag. A bigint column turned the path-naming assertion into a bare `TypeError`, and `logState` failed the test only when `DEBUG_TESTS` was on.
- 54b331d: The public types name no Zod type (`TYPES_E001`). `Timestamp`, `PaginatedResponse` and `Verdict` are plain TS types now, with the same shape as before. The schemas that check them are internal, and a type test locks each schema to its type both ways.

  no docs impact: public API unchanged.
  no demo impact: no demo reads these types.

## 0.3.0

### Minor Changes

- e6b9330: `@arki/testing`: `readManifest` returns `StackNotStarted` or `StackManifestInvalid` (`testing.stack_not_started`, `testing.stack_manifest_invalid`) instead of throwing; the manifest text is checked by a schema. The judge and embedder (`createJudge`, `createEmbedder`) return or raise `OllamaUnavailable` and `OllamaAnswerInvalid` (`testing.ollama_unavailable`, `testing.ollama_answer_invalid`), and the judge scorers turn a judge failure into an `unscorable` score. `setupGlobalTestContainers`, `stackSetup`, the `e2eTest` server fixture, `defineStack` and `RunningStack.stop` always stop what they started, even when a later step or a stop fails. `IntegrationTester.withTransaction` no longer swallows a lost connection. New `serveWorker` helper for the e2e server fixture.

  `@arki/contracts`: the root doc comment says which doors throw and which return; extra tests for `defineId().is` and `operationAt`.

  `@arki/intl`: `loadMessagesFromMultipleDictionaries` and `AppLocaleProvider` look locales up by own key, so `'__proto__'`, `'toString'` or `'constructor'` fall back to the default locale instead of throwing or merging prototype members.

### Patch Changes

- Updated dependencies [7c8ab60]
  - @arki/kv@0.5.0
  - @arki/auth@0.3.1
  - @arki/db@0.5.1

## 0.2.0

### Minor Changes

- Publish compiled JavaScript in `dist/`; every export entry now imports under plain Node from the npm tarball.
- 0de045c: `import '@arki/testing'` no longer needs Docker, msw or `@arki/auth`. The root now holds only factories, assertions, timestamps, debug and performance helpers. `initTester` moved to `@arki/testing/tester-builder`. `IntegrationTester` and the tester types (`TestUser`, `TesterUsers`, `TesterOptions`, `IntegrationTesterConfig`) moved to `@arki/testing/integration-tester`. `setupGlobalTestContainers` and the container helpers moved to `@arki/testing/containers`. The `./types` entry is gone. `@arki/auth`, `testcontainers`, `@testcontainers/postgresql`, `@testcontainers/redis` and `msw` are now optional peer dependencies; install the ones the entries you use need.
- 472cbb1: `assertTimestampRecent` now accepts a `Date`, an `Instant` or a `ZonedDateTime`, like `assertTimestamps`, and narrows to `Timestamp`. `generateDate({ between })` takes the same three kinds for its bounds. `timestamps.ts` also exports `isTimestamp`, `describeKind`, `epochNanoseconds` and `epochMilliseconds`.
- a94009e: Embedding providers removed; use `@arki/embeddings`.

  Removed from `@arki/ai`, and what replaces each in `@arki/embeddings`:

  - `createEmbeddingRuntime`, `resolveEmbeddingSelection`, `EmbeddingRuntime`, `EmbeddingSelection`, `EnvSource`: no replacement reads the environment for you. Build the embedder in your app with `createEmbedder(createOllamaModel(...))` (or the OpenAI, OpenAI-compatible, Cohere, Voyage, Google, Mistral, Jina, Bedrock, Transformers model of the same shape). A failure comes back as a value; narrow it with `isEmbedFailure`.
  - `createEmbedder`, `createEmbeddingProvider`, `Embedder` (old shape), `EmbeddingProvider`, `EmbeddingProviderType`, `EmbeddingProviderConfig`, `RAGConfig.embeddingProvider`: `Embedder`, `embed` and `embedMany` from `@arki/embeddings`. `RAGConfig` now takes `embedder: Embedder`.
  - `OpenAIEmbeddingProvider`: `createOpenAIModel`. Nebius, TEI, vLLM: `createOpenAICompatibleModel`.
  - `MockEmbeddingProvider`: `fakeEmbedder` from `@arki/embeddings/testing`.
  - `buildQueryText`, `QWEN_QUERY_INSTRUCTION`: an `Instruction` on the model (`QWEN3_INSTRUCTION`, or your own) and `purpose: 'query'` on the call.
  - `openaiEmbeddingConfigSchema`, `mockEmbeddingConfigSchema`, `embeddingConfigSchema` and their types: each `@arki/embeddings` model options object has its own schema.
  - The `ai:embeddings` debug logger: use `getLogger('arki:embeddings')` (`DEBUG=arki:embeddings`).
  - Rerankers were removed in slice 8: `createCohereReranker`, `createVoyageReranker`, `createJinaReranker`, `createTeiReranker`, `createTransformersReranker`. The Bedrock and Mixedbread rerankers were not ported.
  - The Mixedbread embedding provider was not ported.

  Removed environment variables (read nowhere in `@arki/ai` now): `EMBEDDING_PROVIDER`, `OPENAI_EMBEDDING_MODEL`, `GOOGLE_EMBEDDING_MODEL`, `MISTRAL_EMBEDDING_MODEL`, `COHERE_API_KEY`, `COHERE_EMBEDDING_MODEL`, `COHERE_RERANK_MODEL`, `VOYAGE_API_KEY`, `VOYAGE_EMBEDDING_MODEL`, `VOYAGE_RERANK_MODEL`, `JINA_API_KEY`, `JINA_EMBEDDING_MODEL`, `JINA_RERANK_MODEL`, `NEBIUS_API_KEY`, `NEBIUS_EMBEDDING_MODEL`, `NEBIUS_EMBEDDING_DIMENSIONS`, `NEBIUS_BASE_URL`, `MXBAI_API_KEY`, `MXBAI_EMBEDDING_MODEL`, `MXBAI_RERANK_MODEL`, `OLLAMA_EMBEDDING_MODEL`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY`, `OPENAI_COMPATIBLE_MODEL`, `OPENAI_COMPATIBLE_DIMENSIONS`, `AWS_REGION`, `BEDROCK_EMBEDDING_MODEL`, `BEDROCK_RERANK_MODEL`, `TRANSFORMERS_JS_MODEL`. Read the ones you still need in your own app.

  Removed dependencies of `@arki/ai`: `@ai-sdk/amazon-bedrock`, `@ai-sdk/cohere`, and the optional peers `voyageai`, `@mixedbread-ai/sdk`, `@huggingface/transformers`.

  `fromArkiEmbedder(embedder)` turns an `@arki/embeddings` embedder into the embedder the `@arki/testing/ai` judge and `similarTo` take. A failure becomes a thrown `Error`. It lives in `@arki/embeddings/testing`, so the two packages depend one way only (embeddings → testing).

- 1971bad: `initTester` no longer erases types, and the package has no unsafe casts left. `tester.db` and `tester.repo` now have the types of the functions you pass to `create`: the database type comes from `createDatabase`, the repository type from the return value of `createRepositories`, and the schema type from `schema`. Before, they were `any` in every app test.

  Breaking: the config has a new required hook, `createDatabase(connectionString)`. The app builds its own database (same relations as production), so the type of `tester.db` comes from one place and relational queries work in tests. This replaces overriding `createDatabaseConnection`, which is gone. The tester still runs migrations and creates the unique test database on its own short-lived connection built from `schema`.

  Breaking: `IntegrationTesterConfig` and `IntegrationTester` take a sixth type parameter, `THandle`: what `createRepositories` and `createContext` receive, the root database or the transaction of `withTransaction` (for example `Db | Transaction`). Type the `db` parameter of `createRepositories` with it. The tester can then swap the database for the transaction without a cast. `tester.db` stays the root database (with its `$client`), `currentTx` is `THandle | null`, and `TesterDatabase<THandle>` is the constraint. `TesterConfig` takes `<TSchema, TDatabase, TRepositories, TContext, TCaller, THandle>`.

  Breaking: factories. The `baseFactories` config option, `tester.factory.register`, `setFactoryRegistry` and the fallback registry are gone. `t.tester.withFactories(factories)` puts the exact object you pass on `tester.factory`; `t.tester.create()` returns a tester with no `factory`. `FactoryRegistry` is now built from a map (`new FactoryRegistry({ user: userFactory })`) and looks factories up by name: `create('user')` is a `User`, an unknown name or a wrong override does not compile. It has `has`, `get`, `create` and `createMany`; `register`, `clear` and `TypedFactoryRegistry` / `TypedFactoryRegistryInstance` are removed.

  Fix: `Factory<T>` had its call signatures in the wrong order, so `factory()` was typed `T` while it returns a `FactoryBuilder<T>` at runtime (and in the docs). `factory()` is now typed `FactoryBuilder<T>`, `factory(overrides)` is `T`. Call sites that used `factory()` as the object must call `factory().build()`; the compiler now finds them.

  Fix: `asUser()`, `asModerator()`, `asAdmin()`, `asGuest()`, `withUser()`, `createUser()` and `tester.caller.*` build their callers on the current database, so inside `withTransaction` they write through the test transaction. Before, they used callers built at setup on the base connection, which skipped the transaction and could wait forever on a lock the transaction held. Read `tester.caller` inside the transaction; a caller kept from before it still uses the base connection.

  The rest of the package no longer uses `any` either. `IntegrationTester` closes database connections, reads `closeEventStore`, and finds tables in the schema (with Drizzle's `is(table, PgTable)`) by checking at runtime instead of casting. The debug helpers, `assertErrorThrown`, `assertNoError`, `comparePerformance` and `baseFactories` take `unknown` instead of `any`. `assertDeepPartialMatch` takes `unknown` and reports a missing property when the actual value is not an object. `createFactory` has real overloads instead of a cast.

  Breaking: `withTransaction` returns `Promise<void>` (it always rolled back and returned `undefined`, so its old `Promise<T>` was a lie). `seed` takes `Record<string, readonly object[]>`, and a name in the schema that is not a table now throws "not found". `assertContainsId` and `assertNotContainsId` need a field name when the items have no `id`. `assertArraySorted` throws when it cannot order two values (it only orders numbers, bigints, strings and dates) instead of passing silently. `TypedFactoryRegistry` has an `unknown` index signature instead of `any`; use `TypedFactoryRegistryInstance` for typed access.

  Fix: `withTransaction` never rolled back. It threw its rollback sentinel inside the Drizzle transaction callback and then caught it there, so the callback returned normally and the transaction committed. The sentinel is now thrown after the callback, outside any catch, so Drizzle always rolls back, whether the callback resolves or throws. An error thrown by the callback is rethrown unchanged after the rollback. Tests that relied on data committed by an earlier test must set up their own data, and writes inside the callback must go through `tester.currentDb` (or `tester.repo`, callers), not `tester.db`, which is the base connection and cannot see uncommitted rows.

- 034a60f: First public release of `@arki/testing`: test containers, an integration tester, typed factories, assertions, MSW mocking and AI scorers. no demo impact: `@arki/testing` is a dev dependency that no registered demo (`drop-studio`) imports.
- e3cf0f6: `assertTimestamps` and `assertUpdatedAfterCreated` accept `Date`, Temporal `Instant` and `ZonedDateTime` timestamps, and compare them by exact epoch nanoseconds. `assertTimestamps` now narrows to `Timestamps` (`{ createdAt: Timestamp; updatedAt: Timestamp }`, where `Timestamp = Date | Instant | ZonedDateTime`) instead of `{ createdAt: Date; updatedAt: Date }`. Both functions are also exported on their own, with the `Timestamp` and `Timestamps` types. An invalid `Date` is now rejected. `@arki/testing` depends on `@arki/date`.

### Patch Changes

- 2c57c1c: Return exact ID generation failures from `defineId` and Auth generators, preserving
  successful prefixes and schema types. Validate and bound the entropy provider
  protocol; retain private causes and observe malformed asynchronous output.

  Propagate failures through modern consumers. Drizzle scalar defaults bridge at
  the foreign callback, while owned transactions restore canonical identity and
  roll back without replaying a returned refusal. FS upload creation returns before
  I/O and declares the same failure tuple in its native RPC contract.

  Handle `isFailure(id)` before using a generated ID. Derive stored ID types from
  the declaration or schema, not the generator's `ReturnType`. See Contracts'
  `docs/upgrades/typed-ids.md`. Legacy DB generators remain unchanged pending their
  separate consumer migration.

- e132ad3: Hand-written object guards now come from `@arki/schema` (`is(value, recordSchema)` or `plainObjectSchema`), per A-39. Replaced: the `isRecord`/`isPlainObject`/`isObject` helpers in `dot`, `cli`, `http`, `expr`, `lock`, `mail`, `embeddings` (its internal `isRecord`, not a public export), `testing` and `payments`, plus inline `typeof x === 'object' && x !== null` checks on unknown values. Behaviour is the same, except that the inline checks and `lock`'s guard no longer let arrays through. `@arki/expr` and `@arki/lock` now depend on `@arki/schema`.
- 8f873ae: Replace the `"./*"` wildcard export with one explicit entry per module: `assertions`, `containers`, `debug`, `factories`, `integration-tester`, `msw`, `performance`, `tester-builder`, `timestamps`, `types` and `vitest-setup`. Every existing import specifier still resolves.
- 2be84c9: Make failure the acyclic validation foundation. Schema parsing now returns exact typed validation failures, and failure revival returns typed protocol/validator defects instead of throwing. Add validated versioned JSON envelopes; retain legacy envelope reads while rejecting non-JSON data and changing output transforms. oRPC error maps validate output-only wire data.

  Migrate consumers to check failures, propagate them through Journal event/write/replay and queue/mail operations, and use explicit exception bridges at foreign callbacks. Journal rejects invalid event entries before inserting them. See `@arki/failure/docs/upgrade-typed-validation.md` for breaking API and stored-data migration details.

- Updated dependencies [b992897]
- Updated dependencies [ebc681b]
- Updated dependencies [49deeb6]
- Updated dependencies [6cc8655]
- Updated dependencies [ff85471]
- Updated dependencies [440c75f]
- Updated dependencies [5d55e12]
- Updated dependencies [be8f8e2]
- Updated dependencies [1e47612]
- Updated dependencies [e132ad3]
- Updated dependencies [49517e2]
- Updated dependencies [8944628]
- Updated dependencies [164e25a]
- Updated dependencies [5d55e12]
- Updated dependencies [29520c1]
- Updated dependencies [b37115d]
- Updated dependencies [36b4da8]
- Updated dependencies [530b86a]
- Updated dependencies [b435e76]
- Updated dependencies [517d297]
- Updated dependencies [9d408cf]
- Updated dependencies [e80211d]
  - @arki/db@0.5.0
  - @arki/auth@0.3.0
  - @arki/kv@0.4.0

## 0.1.3

### Patch Changes

- Updated dependencies
  - @arki/log@0.0.2
  - @arki/db@0.1.2
  - @arki/kv@0.1.2
  - @arki/auth@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies
  - @arki/kv@0.1.1
  - @arki/db@0.1.1
  - @arki/auth@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies
  - @arki/log@1.0.0
  - @arki/db@0.1.1
  - @arki/auth@0.1.1
  - @arki/kv@0.1.1
