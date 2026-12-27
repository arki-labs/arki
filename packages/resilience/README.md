# @arki/resilience

> Retry, timeout, circuit breaker and bulkhead for async calls.

`@arki/resilience` wraps a function that can fail, such as a call to another service, so it retries, gives up after a deadline, or stops calling a service that is down. Use it around network, AI-provider and database calls.

Circuit breaker, timeout and bulkhead run on the [`cockatiel`](https://github.com/connor4312/cockatiel) engine. Retry is its own loop, so a `Clock` can drive its delay. The package has its own public types and errors, so a cockatiel release never changes its API.

**Contents**

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Observability](#observability)
- [Guide](#guide)
- [Cancellation and timing rules](#cancellation-and-timing-rules)
- [Benchmarks](#benchmarks)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/resilience
# or: npm install @arki/resilience
```

`@arki/clock`, `@arki/failure` and `@arki/log` come with it. `@arki/dot` is an optional peer, used only by `@arki/resilience/dot`. Nothing else needs setup.

## Quick start

Call a flaky service. `externalApiPolicy` retries up to 3 times (waits start at 200 ms and double, up to 5 s, with jitter), gives up on a single try after 10 s, and opens a circuit breaker after 5 failures in a row (it tries again after 30 s).

```ts run
import { externalApiPolicy, withResilience } from '@arki/resilience';

let calls = 0;
async function readTemperature(): Promise<number> {
  calls++;
  if (calls < 3) throw new Error('the oven API is asleep'); // fails twice
  return 180;
}

const temperature = await withResilience(readTemperature, externalApiPolicy);
console.log(temperature, `after ${calls} calls`); // 180 after 3 calls
```

A thrown error is retried and, when retries run out, comes back as an `UnexpectedDefect` failure. A returned failure from `@arki/failure` is an answer, not a fault: it is not retried unless `.while(Definition)` names it. See [Failure behaviour](#failure-behaviour).

## When not to use this

- The call is local and cheap, in a hot loop. A policy adds microseconds. Wrap the loop, not each iteration. See [When does the overhead matter?](docs/benchmarks.md#when-does-the-overhead-matter).
- You need retries that survive a restart or run on a schedule. Use `@arki/queue` for jobs and `@arki/journal` for effects. They share the same `backoff` values.
- You need rate limiting across processes. A bulkhead limits concurrency inside one process only.
- You need to hide a bug. A retry repeats a bug; it does not fix it. Return a failure for expected outcomes and let bugs throw.

## Runtime support

Node, Bun, Deno, modern browsers and React Native (Hermes). Pure ESM, with no `node:*` imports. The test table with versions and dates is in [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Each task is a complete example in the [Guide](#guide).

- **Retry and time out a call.** The quick start: `withResilience(fn, externalApiPolicy)`. Presets are in [Pre-configured presets](#pre-configured-presets).
- **Answer with a default when it still fails.** [Fallback](#fallback) and [Throws as failures: `onThrow`](#throws-as-failures-onthrow).
- **Tell the user a service is down.** [Handle a circuit refusal](#handle-a-circuit-refusal).
- **Build your own policy.** [Building policies](#building-policies) and [Named presets](#named-presets).

### Which one to use

- `withResilience(fn, policy)` for one call with a ready policy.
- `createResiliencePolicy(options)` to compose retry, breaker, timeout and bulkhead once and reuse it. This is the main way.
- `withRetry` or `withTimeout` for a quick single concern (see [Quick wrappers](#quick-wrappers)). They build a new policy on each call.
- `definePresets` and the Dot unit when an `@arki/dot` app names its policies.

## Observability

Spans (OpenTelemetry API only, tracer `@arki/resilience`; nothing is exported until the app configures an SDK):

| Span | When | Attributes |
| --- | --- | --- |
| `resilience.execute` | each public owned policy call, including fallback and pre-aborted refusal | `failure.code` on failure |
| `resilience.attempt` | each retry attempt, including its inner policies | `resilience.attempt` (zero-based), `failure.code` on failure |
| `resilience.wait` | each selected retry delay | `resilience.attempt`, `resilience.delay_ms`, `failure.code` on failure |
| `resilience.circuit_breaker` | each breaker admission and execution | `failure.code` on failure; event `resilience.circuit.state_changed` (`resilience.circuit.state`) on a transition |
| `resilience.timeout` | each deadline, until the policy settles | `failure.code` on failure |
| `resilience.bulkhead` | each capacity admission, queue wait and execution | `failure.code` on failure |

A returned failure sets `failure.code`; only a fault (5xx) or a throw (`failure.unexpected_defect`) sets error status. Spans start under the active context: in a Dot app, a preset run by a usecase is a child of the `feature.<feature>.<usecase>` span.

Metrics: `resilience.operations` (counter; `resilience.boundary`, `resilience.outcome`), `resilience.duration` (histogram, seconds; same dimensions), `resilience.circuit.transitions` (counter; `resilience.circuit.state`).

Not instrumented: `noop`, static builders and backoff calculations — pure computation with nothing to wait on. Foreign policies passed to `withResilience` keep their own instrumentation. Details: [Default telemetry](#default-telemetry).

## Guide

### Pre-configured presets

```ts
import { externalApiPolicy, withResilience } from '@arki/resilience';

const data = await withResilience(
  () => fetch('https://oven.example/temperature').then(r => r.json()),
  externalApiPolicy,
);
```

Three curated presets ship out of the box:

- `externalApiPolicy` — retry + timeout tuned for third-party HTTP calls.
- `databasePolicy` — short timeout + retry for transient connection errors.
- `backgroundJobPolicy` — longer timeout + aggressive retry for long-running work.

### Fallback

```ts
import { createResiliencePolicy, withFallback } from '@arki/resilience';

declare function fetchQuote(): Promise<{ price: number }>;

const quotes = withFallback(createResiliencePolicy(), () => null);
const quote = await quotes.execute(() => fetchQuote()); // Quote | null
```

`withFallback(policy, fallback)` returns a policy whose call resolves to `T | F | OwnedFailure`: the function's result, a policy refusal, or what `fallback(error)` returns after callback throws exhaust retry. The type comes from the fallback, so `null` and `{ stale: true }` show up in the result type.

- A fallback never handles a returned failure, including cancellation, circuit refusal, timeout or capacity refusal.
- To fall back on some errors only, rethrow the others: `(error) => { if (!(error instanceof TypeError)) throw error; return cached; }`.
- Put it outermost. `wrap` does not accept a policy with a fallback (a compile error), because inside a retry it would hide the errors the retry needs.

### Throws as failures: `onThrow`

```ts
import { defineFailure, isFailure } from '@arki/failure';
import { backoff, createResiliencePolicy } from '@arki/resilience';

const ExportUnavailable = defineFailure('export.unavailable', { status: 503 });
declare function send(batch: string): Promise<string>;
const batches = ['a', 'b'];

export async function pushAll() {
  const push = createResiliencePolicy({
    retry: backoff.exponential({ base: 500 }).upTo(3).while(ExportUnavailable),
    onThrow: cause => ExportUnavailable({ cause }), // exhausted callback throws, before public normalization
  });

  const delivered: string[] = [];
  for (const batch of batches) {
    const sent = await push.execute(() => send(batch)); // Sent | the failures send returns | ExportUnavailable
    if (isFailure(sent)) return { delivered, stoppedBy: sent }; // one error path, no try/catch
    delivered.push(sent);
  }
  return { delivered, stoppedBy: undefined };
}
```

`onThrow(error)` turns a thrown error that reaches the caller into a value, usually a failure from [`@arki/failure`](https://www.npmjs.com/package/@arki/failure). The call then resolves to `T | Mapped`, typed from the mapper. Without `onThrow`, final callback throws return `UnexpectedDefect`. It is the same word as `attempt(run, onThrow)` in `@arki/failure`.

- It sees only what the retries gave up on, or what they never retry. A returned failure is the answer as before.
- It is outermost. Engine refusals are already returned values and bypass it.
- A cancel by the caller's signal is never mapped; the retry loop returns `Cancelled`.
- Rethrow what you do not recognise, so the public boundary returns an `UnexpectedDefect`: `cause => { if (!isNetworkError(cause)) throw cause; return Unavailable({ cause }); }`.
- `createRetryPolicy` and `withRetry` take it too. A policy with `onThrow` is a `Policy<Mapped>`, so like a fallback it cannot go inside `wrap`.

### Named presets

```ts
import { backoff, definePresets } from '@arki/resilience';

declare function callCarrier(): Promise<string>;

const presets = definePresets({
  carrier: { retry: backoff.exponential({ base: 200, max: 5000 }).upTo(3), timeout: { timeoutMs: 10_000 } },
  search: { bulkhead: { maxConcurrent: 20 } },
});

await presets.carrier.execute(() => callCarrier());
```

Each name gets its own composed policy, so its own breaker. A typo in a name or an option does not compile. A `presets` object shared by two apps shares its breakers too (same downstream, same health). `createResiliencePolicy` and every preset expose `components` (`retry`, `circuitBreaker`, `timeout`, and `bulkhead` when configured): the exact policies the composed one runs, so you can listen to their events.

### Building policies

```ts
import { backoff, createResiliencePolicy, withResilience } from '@arki/resilience';

declare function doWork(signal: AbortSignal): Promise<string>;

const policy = createResiliencePolicy({
  retry: backoff.exponential({ base: 200, max: 5_000, jitter: 0.25 }).upTo(3),
  timeout: { timeoutMs: 5_000 },
  circuitBreaker: { halfOpenAfter: 30_000, consecutiveFailures: 5 },
});

const result = await withResilience(({ signal }) => doWork(signal), policy);
```

Every policy has the same shape, the `Policy` type:

```ts
import type { PolicyContext } from '@arki/resilience';
import { createResiliencePolicy } from '@arki/resilience';

declare function fetchPage(signal: AbortSignal): Promise<string>;
declare const parentSignal: AbortSignal;

const policy = createResiliencePolicy();

await policy.execute(({ signal, attempt }: PolicyContext) => fetchPage(signal), parentSignal);
```

`signal` aborts when the caller's signal aborts, when a timeout policy reaches its deadline, and after a timed call returns. `attempt` is 0 for the first call and 1 for the first retry; it is always 0 under a policy without retry.

### Retry schedules: `backoff`

A `Backoff` says how long to wait before each retry, and when to stop. The same value drives `createRetryPolicy`, `createResiliencePolicy`, `@arki/queue` job retries and `@arki/journal` effect retries.

```ts
import { defineFailure } from '@arki/failure';
import { backoff } from '@arki/resilience';

declare class NetworkError extends Error {}

const DbTimeout = defineFailure('db.timeout', { status: 503 });

backoff
  .exponential({ base: 1_000, max: 30_000, jitter: 0.25 }) // 1 s, 2 s, 4 s ... capped at 30 s, each varied by up to 25%
  .upTo(5) // at most 5 retries (6 calls in all)
  .while(reason => reason instanceof NetworkError); // retry network errors only

backoff.constant(60_000).upTo(1); // one retry, a minute later

backoff.constant(100).upTo(3).while(DbTimeout); // retry thrown errors and this one returned failure
```

- `backoff.exponential({ base, max?, jitter?, random? })` waits `base * 2^(attempt - 1)`, capped at `max` (default and upper bound: `MAX_TIMER_MS` from `@arki/clock`, about 24.8 days). `jitter` (0 to 1, default 0) picks each wait at random within ±`jitter` of the exact value. `random` (default `Math.random`) is the randomness source; pass a fixed function to make jittered waits deterministic in tests.
- `backoff.constant(ms)` waits `ms` before every retry.
- `.upTo(retries)` limits the retries; `upTo(0)` never retries. Without it a backoff retries forever.
- `.while(predicate)` retries only the reasons for which `predicate(reason)` is true. A reason is a thrown error or a returned failure (see below).
- `.while(...definitions)` takes one or more `@arki/failure` definitions. Thrown errors keep retrying as without `while`, returned failures of those definitions retry too, and other returned failures do not. Name them all in one call: a second `while` narrows the first.
- `.delay(attempt, reason)` is the one question a backoff answers: the wait in ms before retry `attempt` (1 for the first retry), or `undefined` for stop. `.maxRetries` is the `upTo` limit, or `Infinity`.

Backoffs are immutable: `upTo` and `while` return a new one, and each only narrows. A bad option throws `InvalidBackoffError` (`ARKI_RESILIENCE_E006`) where the backoff is built.

### Returned failures

A function may return a failure from [`@arki/failure`](https://www.npmjs.com/package/@arki/failure) instead of throwing, for an expected outcome such as "card declined". Retrying it would only repeat it, so retry does not: after one try the failure goes back to the caller as the result.

- A backoff without `while` retries every thrown error and no returned failure.
- A returned failure is retried only when a `while` accepts it. The first `while` decides alone for failures, so a negative predicate such as `reason => !(reason instanceof BadInput)` accepts failures too; name the failures you want instead, as in `.while(DbTimeout)`.
- When the retries run out on a returned failure, the caller gets the last failure as a value. Nothing is thrown, and the result type is still the function's own, so the caller still checks `isFailure`.
- `onFailure` and `onRetry` report a returned failure as `{ value }`. `onGiveUp` fires only for a failure that was retried at least once.
- Circuit breakers and bulkheads see a returned failure as a normal result: it never opens a breaker.

### Testing retries with a clock

Retry delays wait on a `Clock` from `@arki/clock`. Pass a `MockClock` and a retry with delays of seconds finishes at once:

```ts
import { MockClock } from '@arki/clock';
import { UnexpectedDefect } from '@arki/failure';
import { backoff, createRetryPolicy } from '@arki/resilience';

declare function callFlakyApi(): Promise<string>;

const clock = new MockClock();
const policy = createRetryPolicy({ backoff: backoff.exponential({ base: 1_000 }).upTo(3), clock });

const result = policy.execute(callFlakyApi);
await clock.advanceAsync(10_000); // runs the 1 s, 2 s and 4 s delays instantly
await result;
```

`createResiliencePolicy` takes `clock` too; it drives the retry delay.

### Quick wrappers

For one-off calls without a long-lived policy:

```ts
import { backoff, withRetry, withTimeout } from '@arki/resilience';

declare function sendEmail(to: string): Promise<void>;
declare function slowOperation(): Promise<void>;

await withRetry(() => sendEmail('support@example.com'), { backoff: backoff.exponential({ base: 200 }).upTo(3) });
await withTimeout(() => slowOperation(), { timeoutMs: 1_000 });
```

A circuit breaker must remember past failures, so build it once and reuse it:

```ts
import { createCircuitBreakerPolicy, withResilience } from '@arki/resilience';

declare function callDownstream(): Promise<string>;
const breaker = createCircuitBreakerPolicy({ consecutiveFailures: 2 });

await withResilience(() => callDownstream(), breaker); // opens after 2 failures in a row
```

### Handle a circuit refusal

```ts
import { CircuitOpen, createResiliencePolicy, withResilience } from '@arki/resilience';

declare function callDownstream(): Promise<string>;
const policy = createResiliencePolicy();
export async function callWithCache(cachedAnswer: string) {
  const result = await withResilience(() => callDownstream(), policy);
  return CircuitOpen.is(result) ? cachedAnswer : result;
}
```

### Observability

```ts
import { attachPolicyLogger, createResiliencePolicy } from '@arki/resilience';

const policy = createResiliencePolicy();
const logger = {
  info: (message: string) => message,
  warn: (message: string) => message,
  error: (message: string) => message,
};
const detach = attachPolicyLogger(policy, logger, 'billing');
```

`logger` needs `info`, `warn` and `error` methods. The helper subscribes to the events a policy exposes: every policy has `onSuccess` and `onFailure`; a retry policy adds `onRetry` and `onGiveUp`; a circuit breaker adds `onBreak`, `onHalfOpen` and `onReset`; a timeout policy adds `onTimeout`; a bulkhead adds `onReject`. Each event method takes a listener and returns a subscription with `dispose()`. A composed policy (`wrap`, `createResiliencePolicy`, the presets) exposes only `onSuccess` and `onFailure` itself; `createResiliencePolicy` and the presets also give you `components`, whose events are the full set. `attachPolicyLogger` returns a function that ends all its subscriptions.

Event listeners are observation only. They run synchronously, so a listener can still request cancellation through an owned `AbortController`. A listener throw or rejected promise never triggers another operation, opens the breaker, replaces a result, runs a fallback or prevents timeout settlement. Pending observation is never awaited. Put required persistence and other authoritative work in the operation callback.

`attachPolicyLogger` and the Dot adapter log canonical failure codes instead of callback error messages or returned payloads. An unknown throw is labelled `failure.unexpected_defect`. Observer defects emit the same safe code through `arki:resilience`; a broken diagnostic reporter cannot affect execution. Explicit user listeners still receive the original event and own their logging policy. Owned execution emits OpenTelemetry spans by default; see the coverage below.

Observer-defect diagnostics are coalesced while a diagnostic reporter is pending. Reporting resumes after settlement; operation execution never waits for that reporter.

#### Default telemetry

The `@arki/resilience` tracer inherits the active caller context. Configure the SDK and exporters in the application; standalone use and Dot use the same instrumentation. No SDK is installed by this library.

| Span | Boundary |
| --- | --- |
| `resilience.execute` | One public owned policy call, including fallback and pre-aborted refusal |
| `resilience.attempt` | Each retry attempt, including its inner policies |
| `resilience.wait` | The selected retry delay, including cancellation or clock refusal |
| `resilience.circuit_breaker` | Breaker admission and execution, including open-circuit refusal |
| `resilience.timeout` | Deadline ownership until the policy settles |
| `resilience.bulkhead` | Capacity admission, queue wait and execution until settlement |

Composition bypasses nested public wrappers: one logical call has one `resilience.execute` span, while distinct inner policies retain their spans. `noop` needs only the logical span; static builders and backoff calculations need no separate spans. Explicit foreign policies passed to `withResilience` retain their own instrumentation; this coverage is for Arki-owned policies.

Only canonical `failure.code`, zero-based attempt numbers and selected delay milliseconds are collected. Raw callback throws use `failure.unexpected_defect` on the failed inner span; a successful fallback leaves the outer call successful. No exception messages, causes, payloads, IDs or preset names are recorded. Custom child spans inherit the current policy context, including across awaits with an application context manager.

Rejected, pending, repeated and throwing telemetry callbacks cannot replace outcomes or repeat execution. Synchronous cancellation by instrumentation is still respected. A timeout span ends when the policy settles, not when uncooperative foreign work eventually stops. The `@arki/resilience` meter emits these instruments at the same owned boundaries:

| Instrument | Unit | Dimensions |
| --- | --- | --- |
| `resilience.operations` | `{operation}` | `resilience.boundary`, `resilience.outcome` |
| `resilience.duration` | `s` | `resilience.boundary`, `resilience.outcome` |
| `resilience.circuit.transitions` | `{transition}` | `resilience.circuit.state` |

Operations count settlements, including refusals, once per boundary. Outcomes are `success`, `failure`, `throw` or `unclassified` if classification itself is unavailable. Opaque values that cannot prove a canonical failure brand remain successful values. Durations measure dispatch to settlement using the runtime's performance clock (wall-clock fallback when absent); unavailable, nonfinite or backwards samples omit duration only. Nested boundary durations overlap; do not sum them as logical request time. Failure codes and user identifiers are never metric dimensions.

Breaker transitions add `resilience.circuit.state_changed` to the active span and increment the transition counter. Destination states are `open`, `half_open`, `closed` and `isolated` (reserved for the engine's manual isolation state). Opening refusals do not create additional transitions. These are transition counts, not a current-state gauge. There is no policy registry, retained instance or extra transition span.

Metrics remain independent of trace sampling. An application can install its meter provider after constructing policies. Faulty asynchronous metric or breaker-event reporters may coalesce measurements while pending; operations they start do not recursively measure themselves. Execution never waits for telemetry. Existing policy events and safe logger/Dot diagnostics remain available.


### Dot unit

```ts
import { defineApp } from '@arki/dot';
import { orThrow } from '@arki/failure';
import { backoff, definePresets } from '@arki/resilience';
import { resilience } from '@arki/resilience/dot';

declare function callCarrier(): Promise<string>;

const presets = definePresets({
  carrier: { retry: backoff.exponential({ base: 200, max: 5000 }).upTo(3), timeout: { timeoutMs: 10_000 } },
});

const app = orThrow(await defineApp('my-app').infra(resilience(presets)).boot());
await app.services.resilience.run('carrier', () => callCarrier());
```

`services.resilience` has `for(name)` (the preset itself) and `run(name, fn, signal?)`. Names are typed from `presets`. While the app runs, the unit logs the events of every preset component (retry, give up, circuit open / half-open / closed, timeout, bulkhead reject) at `debug` in the `arki:resilience` category. Turn them on with `DEBUG=arki:resilience`. `dispose` ends the subscriptions. For other levels or per-call records, use `attachPolicyLogger`. `@arki/dot` is an optional peer dependency.

## Cancellation and timing rules

- Retry cancellation is cooperative. A callback must watch its `signal` to stop its work. A callback that never settles needs a timeout.
- A timed-out callback may still run. Before you retry on `Timeout`, make sure repeating the effect is safe.
- Errors in event listeners never replace the result of the call. Work that must happen belongs in the callback, not in a listener.
- Timing data is best effort. If the clock is missing or goes backwards, duration fields are left out. The result and the retry and give-up events stay correct. A timing problem never repeats finished work.
- A custom `Backoff` delay must be finite milliseconds from 0 to `MAX_TIMER_MS`, or `undefined` to stop. A custom `Clock` sleep must resolve to `undefined` or one of the `SLEEP_FAILURES`. Anything else returns `UnexpectedDefect` before another attempt.
- Options are checked when you build a policy. A bad breaker, deadline or capacity option throws `AssertError`. Concurrency and failure thresholds must be positive safe integers, queue capacity is zero or more, timings are finite and zero or more, and deadlines fit `MAX_TIMER_MS`.
- `Policy<F, E>` keeps fallback values (`F`) and policy failures (`E`) apart. A policy without retry never returns clock-wait failures.

## Benchmarks

The overhead of a policy on a healthy call, and when it matters: [docs/benchmarks.md](docs/benchmarks.md).

## Failure behaviour

A callback that throws is retried, and a bug or bad option throws at setup. Expected outcomes come back as failure values: check `isFailure(result)`.

| Failure (import)   | Code                              | When                                                         | What you do                                                    |
| ------------------ | --------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| `CircuitOpen`      | `resilience.circuit_open`         | The breaker is open and refuses the call.                     | Do not call; show "service down" or use a fallback.            |
| `Timeout`          | `resilience.timeout`              | The deadline passed.                                          | Retry later, or tell the user. The work may still have run.    |
| `Cancelled`        | `resilience.cancelled`            | The caller's `signal` stopped the call.                       | Stop. Nothing is wrong.                                        |
| `BulkheadRejected` | `resilience.bulkhead_rejected`    | Too many calls at once and the queue is full.                 | Shed the call or retry later.                                  |
| `UnexpectedDefect` | `failure.unexpected_defect`       | The callback threw and nothing mapped the error. The cause stays private. | Treat as a bug; log it.                            |
| `InvalidBackoffError` (thrown) | `ARKI_RESILIENCE_E006`  | A backoff option is misused (such as jitter outside 0 to 1).  | Fix the call. It throws where the builder is called.           |
| (thrown)           | `ARKI_RESILIENCE_PLUGIN_E001`     | The Dot unit was asked for a preset name that is not defined. | Fix the preset name.                                           |

Match failures with each definition's `.is`. Match thrown errors on `code`. These are the only two code schemes: dotted names for returned failures, `ARKI_RESILIENCE_*` for thrown setup errors.

- Callback throws retry by default. After retries and explicit `onThrow`/`withFallback`, an unmapped throw returns `UnexpectedDefect` with the original cause kept private.
- Returned failures are final unless `.while(Definition)` or a predicate accepts them. This includes `CircuitOpen`, `Timeout` and `BulkheadRejected`. They never open an outer breaker and never enter a throw fallback.
- Every call can return `Cancelled` or `UnexpectedDefect`. The lists `RETRY_FAILURES`, `CIRCUIT_FAILURES`, `TIMEOUT_FAILURES` and `BULKHEAD_FAILURES` hold the failures each policy can return. `RESILIENCE_FAILURES` covers composed policies and presets; `wrap` infers the exact union of its inputs.
- `Cancelled` means the caller's signal stopped the call. A retry wait that was cut short keeps its original `SleepCancelled` or `UnexpectedDefect`.

## Limits

- **Retries are bounded only if you bound them.** A backoff without `.upTo(n)` retries forever. `upTo(0)` never retries.
- **Wait cap.** A single wait is at most `MAX_TIMER_MS` from `@arki/clock`, about 24.8 days. `backoff.exponential({ base, max })` caps the wait at `max`.
- **Jitter** is between 0 and 1. Any other value throws `InvalidBackoffError` (`ARKI_RESILIENCE_E006`).
- **Policies with a fallback or `onThrow` cannot go inside `wrap`.** It is a compile error, because inside a retry they would hide the errors the retry needs. Put them outermost.
- **A bulkhead limits one process.** One logical call holds one slot.
- **A breaker is per policy.** Two apps that share a `presets` object share its breakers. Build the breaker once and reuse it.
- **Retry delays use a `Clock`.** A fake clock only moves time when you advance it.

Boundary example: `.upTo(2)` means two retries, so the function is called three times in all.

```ts run
import { MockClock } from '@arki/clock';
import { UnexpectedDefect } from '@arki/failure';
import { backoff, createRetryPolicy } from '@arki/resilience';

let calls = 0;
const clock = new MockClock();
const policy = createRetryPolicy({ backoff: backoff.constant(10).upTo(2), clock });

const outcome = policy.execute(() => {
  calls++;
  throw new Error('down');
});
await clock.advanceAsync(100);
if (!UnexpectedDefect.is(await outcome)) throw new Error('Expected the final callback defect');
if (calls !== 3) throw new Error(`upTo(2) must call the function 3 times, got ${calls}`);
```

## Public imports

| Import                 | What it gives you                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `@arki/resilience`     | Policies, `backoff`, presets, `withResilience`, `withRetry`, `withTimeout`, `withFallback`, `wrap`, `attachPolicyLogger`, the failures and their codes. |
| `@arki/resilience/dot` | The `resilience(presets)` unit for `@arki/dot`, `ResilienceService` and `RESILIENCE_PLUGIN_ERROR_CODES`.     |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map and the rules.
- [Runtime support](docs/runtimes.md) and [Benchmarks](docs/benchmarks.md).
- [llms.txt](llms.txt): the short index for agents.
- [CHANGELOG](CHANGELOG.md): what changed in each version.
- Using it inside an [`@arki/dot`](https://www.npmjs.com/package/@arki/dot) app: see [Dot unit](#dot-unit).

## Support

Report a bug or ask a question in the [Arki issue tracker](https://github.com/arki-labs/arki/issues). Include the policy options and the error `code`.

## License

MIT — see [LICENSE](./LICENSE).
