/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, a returned failure is not retried and never opens a breaker: a runtime behaviour;
 * - law 2, a callback throw is retried: TypeScript does not type what a callback throws;
 * - law 3, a backoff without `upTo` retries forever: a count is a runtime value;
 * - law 4, the first `while` decides alone: every `while` returns the same `Backoff` type;
 * - law 5, cancellation before every attempt: a runtime behaviour;
 * - law 7, beyond the option type: whether a test awaits a real timer is not in the types;
 * - law 8, build a breaker once: two breakers both compile;
 * - law 9, no `cockatiel` type in the API: held by `arki-library-check`;
 * - law 11, only `setTimeout`, `AbortSignal` and `Promise`: an import graph;
 * - law 12, listeners observe only: a runtime behaviour;
 * - law 13, tracing and bounded metric labels: a runtime behaviour;
 * - law 14, no `any` or unsafe casts: held by lint.
 */
import { describe, expectTypeOf, it } from 'vitest';

import { MockClock, SystemClock } from '@arki/clock';

import type { CircuitOpen, Timeout } from './index.js';
import {
  backoff,
  createCircuitBreakerPolicy,
  createRetryPolicy,
  createTimeoutPolicy,
  noop,
  withFallback,
  wrap,
} from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const breaker = createCircuitBreakerPolicy();
const timeout = createTimeoutPolicy({ timeoutMs: 1000 });

describe('the laws the compiler holds', () => {
  it('law 6: a policy with `withFallback` or `onThrow` is outermost and cannot go inside `wrap`', () => {
    const plain = wrap(createRetryPolicy(), breaker, timeout);
    const outermost = withFallback(plain, () => null);
    // @ts-expect-error -- a fallback inside `wrap` would swallow the errors the retry needs
    const fallbackInside = wrap(withFallback(noop, () => null), breaker);
    // @ts-expect-error -- `onThrow` makes a retry a fallback policy, so it cannot go inside either
    const onThrowInside = wrap(createRetryPolicy({ onThrow: () => 'mapped' }), breaker);
    void [outermost, fallbackInside, onThrowInside];
  });

  it('law 7: retry waits on a `Clock`, so a test passes a `MockClock`', () => {
    const tested = createRetryPolicy({ backoff: backoff.constant(10).upTo(2), clock: new MockClock() });
    const live = createRetryPolicy({ clock: new SystemClock() });
    // @ts-expect-error -- a raw timer function is not a `Clock`
    const rawTimer = createRetryPolicy({ clock: setTimeout });
    void [tested, live, rawTimer];
  });

  it('law 10: engine refusals are canonical values in the result, so it is not usable before the check', async () => {
    const opened = await breaker.execute(() => 1);
    expectTypeOf<Extract<typeof opened, ReturnType<typeof CircuitOpen>>>().not.toBeNever();
    // @ts-expect-error -- the result may be `CircuitOpen`, not yet the number
    const unchecked: number = opened;
    const timed = await timeout.execute(() => 'done');
    expectTypeOf<Extract<typeof timed, ReturnType<typeof Timeout>>>().not.toBeNever();
    // @ts-expect-error -- the result may be `Timeout`, not yet the string
    const uncheckedText: string = timed;
    void [unchecked, uncheckedText];
  });
});
