# @arki/testing

> Test tooling for TypeScript backends: containers, factories, assertions, HTTP mocking and AI scorers.

`@arki/testing` gives your tests real Postgres and Redis containers, typed factories, assertions, MSW HTTP mocking, a service stack for end-to-end runs and scorers for AI output. Use it as a dev dependency with Vitest.

## Install

```sh
bun add -D @arki/testing vitest
# or
npm install -D @arki/testing vitest
```

Requirements: Vitest 5, Bun or Deno on Node 22.10 or newer. The package ships TypeScript source, so plain Node cannot load it from `node_modules`: use Vitest, Bun or a bundler. The containers need a reachable Docker daemon.

Add the peers you use. All are optional: `testcontainers`, `@testcontainers/postgresql` and `@testcontainers/redis` for containers, `msw` for HTTP mocking, `@playwright/test` for `e2e` and `playwright/ai`. The Public imports table lists what each entry needs.

## Quick start

Build test data with a factory, then check results with an assertion. This runs with no Docker and no database.

```ts run
import {
  assertContainsId,
  assertErrorThrown,
  assertPaginationValid,
  createFactory,
  createMany,
  faker,
} from '@arki/testing';

type User = { id: string; email: string; role: 'member' | 'admin' };

const userFactory = createFactory<User>(() => ({
  id: `usr_${faker.string.alphanumeric(8)}`,
  email: faker.internet.email(),
  role: 'member',
}));

const member = userFactory({ email: 'member@example.com' }); // returns the object
const admin = userFactory().with('role', 'admin').build(); // a builder, then build()
const team = createMany(userFactory, 3, index => ({ email: `user${index}@example.com` }));

const page = { items: [member, admin, ...team], total: 5, hasMore: false };
assertPaginationValid(page, { itemsCount: 5, total: 5, hasMore: false });
assertContainsId(page.items, admin.id);
await assertErrorThrown(() => Promise.reject(new Error('user not found')), /not found/);
console.log(`${String(page.items.length)} users, admin is ${admin.role}`); // 5 users, admin is admin
```

For a backend test against a real database with role callers and rollback, see the `@arki/auth` package, which has `IntegrationTester` and `initTester`.

## When not to use this

- You test a browser UI in isolation. Use Vitest browser mode or Testing Library.
- You need a database other than Postgres and a store other than Redis. The containers and the integration tester assume those two.
- You want to mock a module. This package starts real services and mocks the network (MSW), not your imports.
- You need it at runtime. This is a dev dependency.

## Runtime support

Runs under Vitest 5, Bun and Deno on Node 22.10 or newer. Not for browsers. Tested versions are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Mock an HTTP API: see [HTTP mocking with MSW](./docs/msw.md) and the [recipe](./docs/recipes/mock-http-api.md). Start a real Postgres for a run: use `setupGlobalTestContainers` from `@arki/testing/containers` in your Vitest `globalSetup` (Docker needed). Score AI output: `@arki/testing/ai` and its `toScore` matcher.

## Failure behaviour

You will meet failure values only in `ai` and `stack`. Every other helper throws when a check fails, so the test fails with the message. A failed assertion is the test result. Only the Ollama calls and the stack manifest return a failure value, listed below.

- Every thrown error has a stable `code` from `TESTING_ERROR_CODES` and a `remediation`. Match on the code, not the message.
- A failed check throws a `TestingError`, which is an `Error`. A value of the wrong type throws a `TestingTypeError`, which is a `TypeError`.

- Assertions name the field, the expected value and the actual value in the message.
- A scorer that cannot score throws `UnscorableError`. It is never a pass, and `.not` does not turn it into one.
- `setupMswServer` fails a test that makes a request no handler matches.
- `captureSpans().named(name)` throws when no finished span or more than one has that name. The message lists every finished span.

These return `@arki/failure` failures instead of throwing:

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `OllamaUnavailable` (from `@arki/testing/ai`) | its own code | Ollama did not answer: it is not running, the call timed out, or it answered with an error status. | Start Ollama, or skip the judge scorer. |
| `OllamaAnswerInvalid` (from `@arki/testing/ai`) | its own code | Ollama answered, but not in the asked shape: not JSON, not the schema, or not one vector per text. | Check the model and the prompt. |
| `StackNotStarted` (from `@arki/testing/stack`) | its own code | `readManifest` found `ARKI_STACK` empty: the test did not run through `playwright test`. | Run through `playwright test`. |
| `StackManifestInvalid` (from `@arki/testing/stack`) | its own code | `readManifest` found text in `ARKI_STACK` that is not the manifest `stackSetup` writes. | Do not set `ARKI_STACK` by hand. |

`OLLAMA_FAILURES` lists every failure a judge or an embedder call returns. A scorer turns either one into an `unscorable` score, never a pass. `READ_MANIFEST_FAILURES` lists every failure `readManifest` returns.

## Limits

- **`withTransaction` only rolls back its own connection.** Code that opens a second connection or another pool commits for real. Rows it writes stay until you call `clearTables`.
- **`setupGlobalTestContainers` sets process env (a hidden side effect).** It sets `NODE_ENV`, `AUTH_SECRET`, `VITE_URL`, `DB_URL`, `REDIS_URL` and `KV_URL`. It does not read `DB_URL` or `REDIS_URL` first, so it cannot point a run at a database you already have. The shared containers' own addresses go in `ARKI_TEST_POSTGRES_URL` and `ARKI_TEST_REDIS_URL` (exported as `POSTGRES_URL_ENV_KEY` and `REDIS_URL_ENV_KEY` from `@arki/testing/containers`), so test workers find them and an app's dev `DB_URL` is never taken for the test container.
- **Default images are `postgres:16` and `redis:7-alpine`.** Pass `postgresImage` or `redisImage` to change them.
- **Without a seed, `faker` output differs on every run.** Call `faker.seed(1)` before a test that compares generated values.
- **`assertTimestampRecent` allows 10 seconds by default.** A timestamp 11 seconds old fails unless you pass `withinSeconds`.
- **MSW handlers reset after every test.** A handler added with `server.use(...)` in one test is gone in the next.
- **`captureSpans` sees only tracers and meters taken after it starts.** A tracer cached at module load keeps its old provider. One capture at a time: the providers are process globals.
- The package does no I/O of its own, so it emits no spans or metrics. `@arki/testing/otel` captures other packages' spans for tests.
- Debug logs use the `testing:*` categories. Show them with `DEBUG_TESTS=true`.

## Public imports

| Import | What it gives you | Needs |
| --- | --- | --- |
| `@arki/testing` | Factories, assertions, timestamps, debug and performance helpers. Loads no Docker or MSW. | nothing |
| `@arki/testing/assertions` | The assertion helpers only. | nothing |
| `@arki/testing/factories` | `createFactory`, `createMany` and `faker` only. | nothing |
| `@arki/testing/timestamps` | Timestamp assertions only. | nothing |
| `@arki/testing/debug` | Debug logging and database dump helpers only. | nothing |
| `@arki/testing/performance` | Timing and budget helpers only. | nothing |
| `@arki/testing/containers` | `setupGlobalTestContainers`, `startPostgresContainer` and `startRedisContainer`. Sets process env (see Limits). | Docker: `bun add -D testcontainers @testcontainers/postgresql @testcontainers/redis` |
| `@arki/testing/containers/postgres` | One real Postgres per run or worker. | Docker: `bun add -D testcontainers @testcontainers/postgresql` |
| `@arki/testing/containers/redis` | One real Redis per run or worker. | Docker: `bun add -D testcontainers @testcontainers/redis` |
| `@arki/testing/containers/mailpit` | One real Mailpit mail catcher per run or worker. | Docker: `bun add -D testcontainers` |
| `@arki/testing/msw` | `setupMswServer`, `http` and `HttpResponse` for mocking HTTP. | `bun add -D msw`, Vitest |
| `@arki/testing/vitest-setup` | The Vitest test API, re-exported. | Vitest |
| `@arki/testing/stack` | Declare the real services of an app once, for end-to-end runs. | Vitest |
| `@arki/testing/stack/contract` | The stack manifest types and `readManifest`. | Vitest |
| `@arki/testing/services/ollama` | The local Ollama daemon, for judge scorers. | an Ollama daemon |
| `@arki/testing/services/http-fixtures` | A small local HTTP server for tests. | nothing |
| `@arki/testing/playwright` | Playwright config, setup and story helpers for a built app. | `bun add -D @playwright/test`, Docker |
| `@arki/testing/ai` | Scorers, `createJudge` and `defineScorer` for AI output. | an Ollama daemon for judge scorers |
| `@arki/testing/ai/vitest` | `expect(...).toScore(scorer)` for Vitest. | Vitest |
| `@arki/testing/playwright/ai` | `expect(...).toScore(scorer)` for Playwright. | `bun add -D @playwright/test` |
| `@arki/testing/otel` | `captureSpans`: finished spans with their parents, and collected metrics. | `bun add -D @opentelemetry/api` |

The full list with every export name is in [llms.txt](./llms.txt).

## Documentation

- [Factories and assertions](./docs/factories-and-assertions.md): the full factory and assertion surface.
- [Debug and performance](./docs/debug-and-performance.md): logging, database dumps, timing and budgets.
- [HTTP mocking with MSW](./docs/msw.md): setup, patterns and why not to stub `fetch`.
- [OpenTelemetry capture](./docs/otel.md): `captureSpans`, parents, metrics, reset and dispose.
- [Recipe: mock an HTTP API](./docs/recipes/mock-http-api.md): one test, one command, expected output.
- [Runtime support](./docs/runtimes.md): tested runtimes and versions.
- [Agent guide](./docs/agent-guide.md): tasks and rules for agents.
- [llms.txt](./llms.txt): the import map.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).

## License

MIT. See [LICENSE](./LICENSE).
