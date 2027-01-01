# @arki/clock

> A clock you pass in, so time-dependent code can be tested without waiting.

`@arki/clock` gives your code a `Clock` to read the time and to wait. `SystemClock` uses real time. `MockClock` moves only when a test says so. Use it when a test must not sleep for real.

## Install

```sh
bun add @arki/clock
# or
npm install @arki/clock
```

It needs no peers and no setup.

## Quick start

Limit a password-reset email to one per 15 minutes. The gate takes a `Clock`, so the test runs a 15-minute window in no time.

```ts run
import { MockClock } from '@arki/clock';
import type { Clock } from '@arki/clock';

function createCooldownGate(clock: Clock, windowMs: number) {
  const lastAllowed = new Map<string, number>();
  return (key: string): boolean => {
    const now = clock.now().getTime();
    const last = lastAllowed.get(key);
    if (last !== undefined && now - last < windowMs) return false;
    lastAllowed.set(key, now);
    return true;
  };
}

const clock = new MockClock(new Date('2026-01-01T00:00:00.000Z'));
const tryAcquire = createCooldownGate(clock, 15 * 60 * 1000);
const first = tryAcquire('ana@example.com'); // true
clock.advance(15 * 60 * 1000 - 1);
const early = tryAcquire('ana@example.com'); // false: 1 ms left in the window
clock.advance(1);
const later = tryAcquire('ana@example.com'); // true: the window is over
if (!first || early || !later) throw new Error('the window did not behave');
console.log(first, early, later); // true false true
```

In production, pass `new SystemClock()` instead of the `MockClock`.

## When not to use this

- You need fake timers for code you do not own. That code calls the global `setTimeout`, and `@arki/clock` cannot reach it. Use a library that patches the globals, such as `@sinonjs/fake-timers`.
- You need a scheduler with cron rules or persistence. A clock only reads time and waits.
- You need dates, zones or durations. Use `@arki/date`, which builds on this package.

## Runtime support

Runs on Node, Bun, Deno, browsers and React Native (Hermes). It is pure ESM and uses only `Date` and `setTimeout`. Tested versions are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Read the time in production code:

```ts run
import { SystemClock } from '@arki/clock';

const clock = new SystemClock();
console.log(clock.now().toISOString()); // the current time, for example 2026-01-01T00:00:00.000Z
```

Jump to a fixed time in a test:

```ts run
import { MockClock } from '@arki/clock';

const clock = new MockClock();
clock.setNow(new Date('2026-06-01T12:00:00.000Z')); // moves time and fires no timers
console.log(clock.now().toISOString()); // 2026-06-01T12:00:00.000Z
```

Run a timer without waiting:

```ts run
import { MockClock } from '@arki/clock';

const clock = new MockClock();
let fired = false;
clock.setTimer(() => {
  fired = true;
}, 5000);
clock.advance(5000); // the callback runs now, in this call
console.log(fired); // true
```

Retry with waits is shown below, in the sleep example under the API.

## API

Everything comes from the one entry, `@arki/clock`: `Clock`, `SystemClock`, `MockClock`, `MAX_TIMER_MS`, `ClockError`, `CLOCK_ERROR_CODES`, `SleepCancelled`, `SleepFailure` and `SLEEP_FAILURES`.

### `Clock`

The type every clock implements:

- `now(): Date` — return the current time as a `Date`.
- `setTimer(callback, ms): () => void` — call `callback` once, `ms` milliseconds from now. Returns a function that cancels the timer. Throws `ARKI_CLOCK_E002` when `ms` is negative, not finite, or above `MAX_TIMER_MS`.
- `sleep(ms, { signal }?): Promise<void | SleepFailure>` — resolve `ms` milliseconds from now. Aborting `signal` clears the timer and returns `SleepCancelled` (private `cause` is `signal.reason`).

`MAX_TIMER_MS` is 2^31 - 1 ms (about 24.8 days), the longest delay every runtime's `setTimeout` honors.

### `SystemClock`

Production implementation backed by the runtime `Date` and `setTimeout`. `now()` returns `new Date()`.

### `MockClock`

Controllable clock for tests.

- `new MockClock(initialNow?: Date)` — defaults to the Unix epoch.
- `now(): Date` — returns a fresh `Date` on every call (callers cannot corrupt internal state by mutating it).
- `advance(ms: number): void` — moves time forward and fires every timer that comes due, in time order, each at its own due time. A timer set by a firing callback fires too if it is due within the step. Throws `ClockError` (`ARKI_CLOCK_E001`) on negative or non-finite values.
- `advanceAsync(ms: number): Promise<void>` — like `advance`, but lets pending promise callbacks run before the first timer and after each one. Use it when async code sets the next timer after an `await`, like a retry loop. It waits one real macrotask per timer, so do not mix it with fake timers that replace `setTimeout`.
- `setNow(date: Date): void` — sets absolute time; allowed to go backward for arranging past scenarios. Fires no timers.

```ts run
import { MockClock } from '@arki/clock';
import { isFailure } from '@arki/failure';

const clock = new MockClock();
async function callWithRetry(): Promise<number> {
  let tries = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    tries += 1;
    const outcome = await clock.sleep(1000 * 2 ** attempt); // 1 s, 2 s, 4 s between tries
    if (isFailure(outcome)) throw outcome;
  }
  return tries;
}

const result = callWithRetry();
await clock.advanceAsync(7000); // all the retry delay, in about a millisecond
if ((await result) !== 3) throw new Error('expected three tries');
```

## Failure behaviour

A bad delay or step (a bug in your code) throws `ClockError`. A cancelled `sleep` returns a failure value, `SleepCancelled`. Defects while the timer is set up or cleaned up come back as `UnexpectedDefect` from `@arki/failure`.

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `ClockError` | `ARKI_CLOCK_E001` | `MockClock.advance` or `advanceAsync` gets a negative, `NaN` or non-finite step. | Pass a step of 0 or more. Use `setNow` to go back. |
| `ClockError` | `ARKI_CLOCK_E002` | `setTimer` or `sleep` gets a delay that is negative, not finite, or above `MAX_TIMER_MS`. | Pass a valid delay. Split a longer wait into steps. |
| `ClockError` | `ARKI_CLOCK_E004` | A custom clock's `setTimer` returned no cancel function. `sleep` returns `UnexpectedDefect` with this error as its private `cause`. | Return a function that cancels the timer. |
| `SleepCancelled` | `clock.sleep_cancelled` | The signal aborted the sleep. The private `cause` is `signal.reason`. | Stop the work, or retry. |
| `UnexpectedDefect` | `failure.unexpected_defect` | The timer or listener setup or cleanup broke. | Treat it as a bug and report it. |

`SLEEP_FAILURES` holds exactly `SleepCancelled` and `UnexpectedDefect`. Private causes are left out when a failure is serialized. Callbacks you pass to `setTimer` or run through `MockClock.advance` keep their own exceptions: the clock does not catch them. `now()` and `setNow()` cannot fail.

Handle an aborted sleep like this:

```ts run
import { MockClock, SleepCancelled } from '@arki/clock';

const clock = new MockClock();
const controller = new AbortController();
const waiting = clock.sleep(1000, { signal: controller.signal });
controller.abort('user cancelled');
const outcome = await waiting;
if (!SleepCancelled.is(outcome)) throw new Error('sleep should have returned cancellation');
console.log(outcome.cause); // user cancelled
```

## Limits

- The longest delay is `MAX_TIMER_MS`: 2^31 - 1 ms, about 24.8 days. `setTimer(fn, MAX_TIMER_MS)` works. `setTimer(fn, MAX_TIMER_MS + 1)` throws `ARKI_CLOCK_E002`. Split a longer wait into steps.
- `MockClock.advance` is synchronous. A timer that async code sets after an `await` does not exist yet. Use `advanceAsync`, which waits one real macrotask per timer.
- `setNow` moves time and fires no timers, even ones it jumps past.
- A timer has no jitter and no drift. `SystemClock` timers are as exact as the platform `setTimeout`.
- The clock does not patch the globals. Code that calls `Date` or `setTimeout` directly is not controlled.
- The package does no I/O, so it emits no spans or metrics.
- `sleep` waits for any asynchronous cleanup the timer provider returns before it settles. A registration failure while sleeping becomes a defect. One after the sleep finished is observed and does not change the result.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/clock` | The `Clock` type, `SystemClock`, `MockClock`, `MAX_TIMER_MS`, `ClockError`, `CLOCK_ERROR_CODES`, `SleepCancelled`, `SleepFailure` and `SLEEP_FAILURES`. |

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks, rules that bite, errors.
- [Runtime support](./docs/runtimes.md): tested runtimes and versions.
- [Benchmarks](./docs/benchmarks.md): speed against the platform clocks and `@sinonjs/fake-timers`.
- [llms.txt](./llms.txt): the index an agent reads first.
- [Changelog](./CHANGELOG.md).

`@arki/clock` works on its own. It also works with the [`@arki/dot`](https://www.npmjs.com/package/@arki/dot) application framework.

## Support

Report a bug or ask a question at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Include the delay or step you passed and the error code you saw.

## License

MIT. See [LICENSE](./LICENSE).
