# @arki/async

> Timing and concurrency helpers on plain Promises and `AbortSignal`.

`@arki/async` gives you an abortable `sleep`, `debounce` and `throttle` that match lodash, and helpers that run tasks together (`all`, `mapConcurrent`, `race`, `timeout`). A helper that is cancelled or runs out of time returns a `Cancelled` or `Deadline` value instead of throwing. Use it when you start several async jobs and need them to stop cleanly.

- **Same as lodash.** `debounce` and `throttle` call the function at the same moments as lodash, with the latest arguments.
- **No leaks.** `sleep` clears its timer and its abort listener when it settles. `all`, `mapConcurrent` and `race` never settle while a task they started is still running.

- [Install](#install)
- [Quick start](#quick-start)
- [Common tasks](#common-tasks)
- [Timing API](#timing-api)
- [Scopes and structured concurrency](#scopes-and-structured-concurrency)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/async
# or
npm install @arki/async
```

It needs no peers and no setup.

## Quick start

Load five pages, four at a time, and give up after five seconds. If the time runs out, you get a `Deadline` value, not a thrown error.

```ts run
import { mapConcurrent, sleep, timeout } from '@arki/async';
import { isFailure, orThrow } from '@arki/failure';

const urls = ['/a', '/b', '/c', '/d', '/e'];

// A stand-in for a real fetch: it waits 10 ms, then returns text.
async function loadPage(url: string, signal: AbortSignal): Promise<string> {
  orThrow(await sleep(10, { signal }));
  return `page ${url}`;
}

const pages = await timeout(
  signal => mapConcurrent(urls, (url, taskSignal) => loadPage(url, taskSignal), { concurrency: 4, signal }),
  5000,
);
if (isFailure(pages)) throw new Error(pages.code); // for example async.deadline
console.log(pages.length, pages[0]); // 5 page /a
```

Debounce and throttle work like lodash:

```ts run
import { debounce, sleep, throttle } from '@arki/async';
import { orThrow } from '@arki/failure';

const saved: string[] = [];
const save = debounce((text: string) => {
  saved.push(text);
}, 300); // runs 300 ms after the last call
const onScroll = throttle((_y: number) => undefined, 100); // runs at most every 100 ms

save('a');
save('ab');
save.flush(); // run the pending call now, with the latest arguments
save.cancel(); // drop whatever is still pending
onScroll(10);
orThrow(await sleep(5));
if (saved.join() !== 'ab' || save.pending) throw new Error(`unexpected: ${saved.join()}`);
console.log(saved); // [ 'ab' ]
```

## When not to use this

- You need fibers, typed effects or a scheduler with retries and backoff. Use `@arki/resilience` for retries, or an effect library.
- You need to stop code that ignores `AbortSignal`. Cancellation here is cooperative: a task that never reads its signal keeps running.
- You need a mutex or a semaphore: `@arki/async` has none. Use `@arki/lock` with its memory store.
- You need a deferred promise: it has none. Use `Promise.withResolvers()`, or `new Promise` with captured `resolve` and `reject` on Hermes.

## Runtime support

Runs on Node, Bun, Deno, browsers and React Native (Hermes). It uses `setTimeout`, `AbortController` and `AbortSignal`, and does nothing on import. Tested versions are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Wait without blocking, and stop early when a signal aborts:

```ts run
import { Cancelled, sleep } from '@arki/async';

const controller = new AbortController();
const waiting = sleep(1000, { signal: controller.signal });
controller.abort();
const outcome = await waiting;
console.log(Cancelled.is(outcome)); // true
```

Run tasks together and stop all of them when one fails (see `all` below). Put a deadline on any task with `timeout` (see the quick start).

Own a resource for the length of some work (`scoped`). The client closes on every path, after all started loads settle:

```ts run
import { mapConcurrent, resource, scoped } from '@arki/async';
import { isFailure } from '@arki/failure';

type Client = { load(url: string): Promise<string>; close(): Promise<void> };
const openClient = async (): Promise<Client> => ({
  load: url => Promise.resolve(`page ${url}`),
  close: () => Promise.resolve(),
});

const result = await scoped({ client: resource(openClient, client => client.close()) }, ({ client }, signal) =>
  mapConcurrent(['/a', '/b'], url => client.load(url), { concurrency: 2, signal }),
);
if (isFailure(result)) throw new Error(result.code);
console.log(result); // [ 'page /a', 'page /b' ]
```

## Timing API

### `sleep(ms, { signal, clock }?)`

Returns a promise that resolves after `ms` milliseconds. `ms` is a number from `0` to `2_147_483_647` (about 24.8 days).

- `sleep(0)` still waits for the next macrotask. It never resolves in the same tick.
- An invalid `ms` rejects the promise with `ARKI_ASYNC_E001`. `sleep` never throws synchronously.
- An already-aborted signal returns `Cancelled` and creates no timer. Aborting during the wait clears the timer before returning cancellation; its private cause is `signal.reason`. Clock provider faults return `UnexpectedDefect`. A default-clock wait with no signal has no cancellation outcome; an injected clock retains its cancellation contract.
- `clock` is the `@arki/clock` `Clock` whose timer it waits on. The default is the system clock. Pass a `MockClock` and its `advance(ms)` ends the wait, so tests run instantly without fake timers.

```ts run
import { sleep } from '@arki/async';
import { MockClock } from '@arki/clock';
import { isFailure } from '@arki/failure';

const clock = new MockClock();
const done = sleep(60_000, { clock });
clock.advance(60_000);
const outcome = await done; // no real minute passed
if (isFailure(outcome)) throw new Error(outcome.code);
```

### `debounce(fn, wait, { leading, trailing, maxWait, clock, onError }?)`

Delays `fn` until `wait` ms pass without a new call.

| Option     | Default | Meaning                                                                   |
| ---------- | ------- | ------------------------------------------------------------------------- |
| `leading`  | `false` | Call on the first call of a burst.                                        |
| `trailing` | `true`  | Call after the burst ends, with the latest arguments.                     |
| `maxWait`  | none    | Longest a burst may delay the call. Values below `wait` are raised to it. |
| `clock`    | system  | The `Clock` whose time and timers it uses. Pass a `MockClock` in tests.   |
| `onError`  | none    | Receives an error `fn` throws, or a rejection of the promise it returns.  |

With `leading` and `trailing` both on, `fn` runs on the trailing edge only if there was more than one call in the burst.

An error from `fn` never reaches the caller and never breaks the schedule. It goes to `onError`; without `onError` it is rethrown from a microtask, so it still shows up as an uncaught error.

### `throttle(fn, wait, { leading, trailing, clock, onError }?)`

Calls `fn` at most once per `wait` ms. It is `debounce` with `maxWait = wait`, and both edges on by default. `clock` and `onError` work as in `debounce`.

### `Scheduled<A>`

What `debounce` and `throttle` return. Call it like `fn`.

| Member     | Meaning                                                                   |
| ---------- | ------------------------------------------------------------------------- |
| `cancel()` | Drops the pending call and resets the timers.                             |
| `flush()`  | Runs the pending trailing call now. Does nothing when nothing is pending. |
| `pending`  | `true` while a timer runs and a call may still fire.                      |

The returned function does not use `this`. Callers who need the result can `await` inside `fn`; promise-returning variants are left out on purpose.

## Scopes and structured concurrency

The guarantees Effect is known for (owned lifetimes, no orphaned work, cleanup that always runs) on plain Promises and `AbortSignal`. No fibers, no effect type. Every task takes a `signal`; cancellation is cooperative, so pass that signal on to `fetch`, `sleep` and anything else that accepts one.

### `scoped(plan, body, { signal, deadline }?)`

Describe owned work before starting it. `resource(open, close)` acquires a value and registers cleanup only on success. To tell descriptors apart without running them, `isScopeEntry(value)` is true for any `resource`, `cleanup` or `child` descriptor this module made, and `isResource(value)` only for a `resource`; neither acquires anything. `cleanup(close)` registers a finalizer; `child(run)` starts work whose settlement belongs to the scope. The body receives the successful resources and a cancellation signal.

```ts run
import { cleanup, resource, scoped } from '@arki/async';
import { isFailure } from '@arki/failure';

const events: string[] = [];
const rows = await scoped(
  {
    db: resource(
      () => ({ query: () => ['select 1'] }),
      () => {
        events.push('db closed');
      },
    ),
    metrics: cleanup(() => {
      events.push('metrics flushed');
    }),
  },
  ({ db }) => db.query(),
);
if (isFailure(rows)) throw new Error(rows.code);
if (rows[0] !== 'select 1' || events.join() !== 'metrics flushed,db closed') throw new Error(events.join());
```

Closure stops admission, requests cancellation, joins every admitted child/acquisition, then runs finalizers newest first, one at a time. Every finalizer is attempted. A child may use its resources while responding to shutdown. Noncooperative work keeps closure pending; a deadline cannot forcibly stop JavaScript.

A single refusal is returned unchanged. Multiple primary or cleanup failures produce `ScopeFailed`, with exact local members in its private `cause`. Public serialized data contains only counts; revival does not reconstruct private members. Unknown throws become `UnexpectedDefect`. External abort reasons become `Cancelled`; a separate deadline signal becomes `Deadline`. Normal owner-requested shutdown is control flow, not a failed result.

Use lexical nesting when one resource or child needs an earlier resource. Use `openScope(plan)` when transferring a lifetime: check its result with `isFailure`, then retain and eventually await the successful handle's `close()`. Repeated closes share the complete settlement.

For dynamic work, `dynamicScope([CanonicalFailure, ...])` fixes the allowed failure definitions before its body runs. Its `acquire`, `defer`, and `fork` registrations cannot enlarge that contract. An admitted acquisition failure remains owned even when its returned promise is ignored; recover before admission or in a separately supervised attempt.

Owned lifetimes (`scoped`, `openScope`, `dynamicScope`, and `createLifetime`) emit one OpenTelemetry `async.scope` span and an `async.scope.duration` histogram under `@arki/async`. The span stays open through cancellation, child joining and cleanup. It records failure codes, status and counts; resource values, abort reasons and private causes are never exported. Owner-requested shutdown is successful control flow. Descriptor construction and guards do not emit spans. Concurrent calls emit one `async.all`, `async.mapConcurrent`, `async.race` or `async.timeout` span and an `async.operation.duration` histogram. Task callbacks activate the owner context; no per-item span duplicates it. A timeout span ends at the deadline; late task settlement cannot end it again. Raw Clock methods, sleep and debounce/throttle are timing substrates observed by enclosing work and do not emit a span per timer.

Install your SDK and context manager at the app entry; providers may be registered after importing this package. With no SDK the API is a no-op. Scope callbacks activate the owned span, so nested scopes, custom OTel operations and app-configured log correlation share its trace. Use the typed `@opentelemetry/api` context, trace and metrics APIs for custom instrumentation. The library installs no SDK, logger or runtime-specific context manager. Telemetry failures cannot change callback execution or scope outcomes. Context across awaits requires an app-provided context manager for the runtime (including Hermes).

### `all(tasks, { concurrency, signal }?)`

`Promise.all` for tasks that take a signal, typed per position like `Promise.all`.

```ts run
import { all } from '@arki/async';
import { isFailure } from '@arki/failure';

const getUser = (_signal: AbortSignal) => Promise.resolve({ name: 'Ana' });
const getOrders = (_signal: AbortSignal) => Promise.resolve([1, 2, 3]);

const result = await all([signal => getUser(signal), signal => getOrders(signal)]);
if (isFailure(result)) throw new Error(result.code);
const [user, orders] = result;
if (user.name !== 'Ana' || orders.length !== 3) throw new Error('unexpected results');
```

At most `concurrency` tasks run at once (default: all). On the first rejection the shared signal aborts so the siblings see it, no pending task starts, and the promise waits for the tasks in flight to settle before returning `UnexpectedDefect` with that first exception as its private cause. No task outlives the call. Aborting `signal` does the same and returns `Cancelled`. On success the signal is left alone, so a result tied to it (a `fetch` response body) stays readable.

### `mapConcurrent(items, fn, { concurrency, signal }?)`

The same contract as `all`, for a list: maps `items` through `fn(item, signal, index)` and resolves with the results in input order. `items` is read in full before the first call.

```ts
import { mapConcurrent } from '@arki/async';

declare const urls: string[];

const pages = await mapConcurrent(urls, (url, signal) => fetch(url, { signal }).then(r => r.text()), {
  concurrency: 4,
});
```

### `race(tasks, { signal }?)`

The first task to **fulfill** wins, like `Promise.any`. This is not `Promise.race`, where the first task to settle wins even when it rejects.

```ts
import { race } from '@arki/async';

declare const mirrors: string[];

const body = await race(mirrors.map(url => signal => fetch(url, { signal }).then(r => r.text())));
```

When one task fulfills, every other task's signal aborts, and the promise waits for those losers to settle before it resolves. The winner's signal is never aborted. When every task rejects, it returns `UnexpectedDefect` with a private `AggregateError` of their exceptions in input order. An empty task list is static misuse and rejects with `AggregateError`. Aborting `signal` aborts every task, waits for them, and returns `Cancelled`.

### `timeout(task, ms, { signal, clock }?)`

Runs `task` with a deadline.

```ts
import { timeout } from '@arki/async';

declare const url: string;

const res = await timeout(signal => fetch(url, { signal }), 5000); // returns Deadline after 5 s
```

At `ms` the task's signal aborts with the canonical `Deadline` value and the operation returns that value. Task exceptions return `UnexpectedDefect`; external cancellation returns `Cancelled`. Late settlements remain observed. Cancellation is cooperative: `timeout` does not wait for a task that ignores its signal, so such a task can keep running. Passing a scope signal to `timeout` does not make its detached settlement owned. Await the original work or register it with `child`; prefer a scope deadline signal when resources must stay alive until work settles. `ms` follows the `sleep` rules (`ARKI_ASYNC_E001`). `clock` sets whose timer measures the deadline, as in `sleep`.

### Invalid `concurrency`

`concurrency` must be a positive integer or `Infinity`. Anything else rejects with `ARKI_ASYNC_E005` before any task starts.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK):

| Span                                                              | When                                                                                                                          | Attributes                                                                                                                                                                               |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `async.scope`                                                     | each owned lifetime (`scoped`, `openScope`, `dynamicScope`, `createLifetime`), open through cancellation, joining and cleanup | `async.scope.primary.count`, `async.scope.cleanup.count`, `async.scope.finalizer.count`, `async.scope.cancelled`, `async.scope.deadline`; `failure.code` and `failure.status` on failure |
| `async.all`, `async.mapConcurrent`, `async.race`, `async.timeout` | each call                                                                                                                     | `failure.code` and `failure.status` on failure                                                                                                                                           |

The status is error only for a fault (`isFault`, status 500 or higher); `Cancelled` and other 4xx outcomes leave it unset. Resource values, abort reasons and private causes are never attributes. Task callbacks run in the owner's span, so there is no span per item.

Metrics: `async.scope.duration` (histogram, ms; `async.scope.outcome`) and `async.operation.duration` (histogram, ms; `async.operation`, `async.outcome`).

Not instrumented: raw `Clock` methods, `sleep`, `debounce` and `throttle` — timing parts that the enclosing work's span already covers; a span per timer would only add noise.

## Failure behaviour

What you will see: a `Cancelled` value when a signal aborts, a `Deadline` value when time runs out, and an `UnexpectedDefect` value when a task throws. A bad delay or `concurrency` value (a bug) throws `AsyncError`, and async helpers reject their promise for it. A failure a task returns on purpose stays as it is.

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `Cancelled` | `async.cancelled` | An external signal or clock provider cancelled the operation. | Stop the work; this is normal. |
| `Deadline` | `async.deadline` | The owned deadline elapsed (`timeout`, `scoped` with `deadline`). | Retry, or report a timeout. |
| `ScopeFailed` | `async.scope_failed` | A scope had several failures. The public data holds the counts. | Fix the failing tasks; read the counts. |
| `UnexpectedDefect` | `failure.unexpected_defect` | A task callback threw, or a timer provider failed. The private cause holds the exception. | Treat it as a bug. |
| `AsyncError` | `ARKI_ASYNC_E001` | A delay is outside the supported timer range. | Pass a delay from 0 to `MAX_WAIT_MS`. |
| `AsyncError` | `ARKI_ASYNC_E005` | `concurrency` is not a positive integer or `Infinity`. | Fix the number. |
| `FailureError` | `ARKI_FAILURE_E008` | An internal check of this package failed. | It is a bug in `@arki/async`. Report the call. |

`race` returns the first task to fulfil. A losing rejection does not replace a later fulfilled value. When every task rejects, the exceptions stay in the private aggregate cause. `all` and `mapConcurrent` keep fulfilled `Failure` values as plain elements and do not stop because of them. `debounce` and `throttle` call your function directly, so what it throws is yours to handle. They do not watch promises the callback returns.

```ts run
import { Deadline, sleep, timeout } from '@arki/async';

const outcome = await timeout(signal => sleep(1000, { signal }), 10);
if (!Deadline.is(outcome)) throw new Error('expected a deadline');
console.log(outcome.code); // async.deadline
```

## Limits

- The longest wait is `MAX_WAIT_MS`: 2^31 - 1 ms, about 24.8 days. `sleep(2_147_483_647)` works. `sleep(2_147_483_648)` rejects with `ARKI_ASYNC_E001`. Sleep again when the timer fires for longer waits.
- Cancellation is cooperative. `timeout(task, 100)` rejects at 100 ms, but a task that ignores its signal keeps running after that.
- `concurrency` is a positive integer or `Infinity`. `concurrency: 0` rejects with `ARKI_ASYNC_E005` before any task starts.
- `all` and `mapConcurrent` read their input in full before the first call. Do not pass an endless iterable.
- `race` returns the first task to fulfill, not the first to settle. A fast failure does not win.
- `debounce` and `throttle` return no result and do not use `this`. Await inside the function when you need a result.
- `async.scope.duration` and `async.operation.duration` metrics and spans are listed in the Observability section below. Nothing is exported until your app configures an OpenTelemetry SDK.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/async` | `sleep`, `debounce`, `throttle`, `all`, `mapConcurrent`, `race`, `timeout`, the scope tools (`scoped`, `resource`, `child`, `cleanup`, `openScope`, `dynamicScope`, `createLifetime`) and the failure values. |
| `@arki/async/errors` | `AsyncError`, its codes, `MAX_WAIT_MS`, and the `Cancelled`, `Deadline` and `ScopeFailed` failures. `scopeAggregate` builds a `ScopeFailed` from lists of primary and cleanup failures, keeping the exact members in its private `cause`. |

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks, rules that bite, errors.
- [Runtime support](./docs/runtimes.md): tested runtimes and versions.
- [llms.txt](./llms.txt): the index an agent reads first.
- [Changelog](./CHANGELOG.md).

## Support

Report a bug or ask a question at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Include the call, the options and the error code you saw.

## License

MIT. See [LICENSE](./LICENSE).
