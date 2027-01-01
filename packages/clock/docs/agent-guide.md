# @arki/clock for agents

The long form of [llms.txt](../llms.txt). When they disagree, `src/index.ts` wins.

## The model

1. A `Clock` has three methods: `now()`, `setTimer(callback, ms)` and `sleep(ms, { signal }?)`.
2. `SystemClock` is the real one. `MockClock` is the test one: time moves only when you call `advance`, `advanceAsync` or `setNow`.
3. Code that needs time takes a `Clock` parameter and defaults it to `new SystemClock()`.
4. Both clocks apply the same delay rules and return the same cancellation definition and throw the same setup `ClockError` codes.

## Task map

### Make time-dependent code testable

1. Add a `clock: Clock` parameter. Default it to `new SystemClock()` at the edge of the app.
2. Replace `new Date()` with `clock.now()` and `setTimeout` with `clock.setTimer`.
3. In the test, pass a `MockClock` and call `advance`.

```ts run
import type { Clock } from '@arki/clock';
import { MockClock } from '@arki/clock';

function isExpired(clock: Clock, at: Date): boolean {
  return clock.now().getTime() > at.getTime();
}

const clock = new MockClock(new Date('2026-01-01T00:00:00.000Z'));
const deadline = new Date('2026-01-01T01:00:00.000Z');
if (isExpired(clock, deadline)) throw new Error('not expired yet');
clock.advance(60 * 60 * 1000 + 1);
if (!isExpired(clock, deadline)) throw new Error('should be expired');
```

### Test a retry loop that waits between tries

1. Start the code under test without awaiting it.
2. Call `await clock.advanceAsync(totalDelay)`. It lets promise callbacks run between timers, so the next timer exists before time moves on.
3. Await the code under test.

```ts run
import { isFailure } from '@arki/failure';
import { MockClock } from '@arki/clock';

const clock = new MockClock();
async function retry(attempts: number): Promise<number> {
  let tries = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    tries += 1;
    const outcome = await clock.sleep(1000 * 2 ** attempt);
    if (isFailure(outcome)) throw outcome;
  }
  return tries;
}

const done = retry(3);
await clock.advanceAsync(7000); // 1 s + 2 s + 4 s
if ((await done) !== 3) throw new Error('expected three tries');
```

### Cancel a wait

1. Pass an `AbortSignal` to `sleep` as `{ signal }`.
2. Await the outcome and check `SleepCancelled.is(outcome)`; cancellation is returned, never rejected.

## Rules that bite

- `advance` is synchronous. A timer that async code sets after an `await` is not there yet. Use `advanceAsync`.
- Do not mix `advanceAsync` with fake timers that replace `setTimeout`. It waits one real macrotask per timer.
- `setNow` fires no timers, even when it jumps past their due time.
- A delay above `MAX_TIMER_MS` (2^31 - 1 ms, about 24.8 days) throws. Split a longer wait.
- `MockClock.now()` returns a new `Date`. Changing it does not move the clock.

## Errors

| Code              | Meaning                                                        | What to do                                  |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------- |
| `ARKI_CLOCK_E001` | `advance` or `advanceAsync` got a negative or non-finite step. | Pass zero or more. Use `setNow` to go back. |
| `ARKI_CLOCK_E002` | A delay is negative, not finite, or above `MAX_TIMER_MS`.      | Pass a valid delay. Split long waits.       |
| `ARKI_CLOCK_E004` | A custom clock's `setTimer` returned no cancel function. `sleep` returns `UnexpectedDefect` with this error as its `cause`. | Return a function that cancels the timer. |
| `clock.sleep_cancelled` | The signal aborted a `sleep`; private `cause` is `signal.reason`. | Handle the returned outcome. |

## Verify

```sh
bun run test
bun run test:docs
bun ../../tooling/library/src/llms.ts --check
```

Sleep waits for asynchronous cleanup returned by a provider before settling. Asynchronous listener registration rejection becomes a defect while sleep is pending; a rejection after completion is observed without changing the completed outcome. Owned sleep provider registration and cleanup defects return canonical `UnexpectedDefect` from `@arki/failure`. `SLEEP_FAILURES` contains exactly `SleepCancelled` and `UnexpectedDefect`; private causes are excluded from serialization.

The retired abort exception code `ARKI_CLOCK_E003` is removed. Match returned `SleepCancelled`; `CLOCK_ERROR_CODES` contains only the live configuration errors E001, E002 and E004. E003 is never reused.
