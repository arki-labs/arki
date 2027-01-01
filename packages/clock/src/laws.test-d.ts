/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, take a `Clock` instead of `Date.now()` or `setTimeout`: the globals stay callable;
 * - law 2, no global clock: there is nothing to install, and an absent export proves nothing more;
 * - law 3, time moves forward only: a step is a `number`, checked at runtime (`ARKI_CLOCK_E001`);
 * - law 4, a valid delay: a delay is a `number`, checked at runtime (`ARKI_CLOCK_E002`);
 * - law 5, a fresh `Date` from `now()`: a runtime behaviour;
 * - law 6, beyond the result type: the private `cause` and the cleared timer are runtime behaviour;
 * - law 7, no `node:*` import: an import graph, not a type;
 * - law 8, beyond the outcome and code types: a thrown `ClockError` is not in the types;
 * - law 9, no hand-written benchmark numbers: prose, not code.
 */
import { describe, expectTypeOf, it } from 'vitest';

import { defineFailure, UnexpectedDefect } from '@arki/failure';

import type { ClockError, SleepFailure } from './index.js';
import { CLOCK_ERROR_CODES, MockClock, SleepCancelled } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const clock = new MockClock();
const OtherFailure = defineFailure('laws.other', { status: 500 });
declare const error: ClockError;

describe('the laws the compiler holds', () => {
  it('law 6: an aborted sleep is a `SleepCancelled` in the result, so the result is not plain `void`', async () => {
    const result = await clock.sleep(10, { signal: AbortSignal.abort() });
    // @ts-expect-error -- the result may be `SleepCancelled` or `UnexpectedDefect`, not yet `void`
    const unchecked: void = result;
    const cancelled = SleepCancelled.is(result) ? result.code : undefined;
    void [unchecked, cancelled];
  });

  it('law 8: the sleep outcome is exactly `SLEEP_FAILURES`, and a code outside the registry does not compile', () => {
    expectTypeOf(UnexpectedDefect({ cause: new Error('boom') })).toExtend<SleepFailure>();
    // @ts-expect-error -- a failure outside `SLEEP_FAILURES` is not a sleep outcome
    expectTypeOf(OtherFailure()).toExtend<SleepFailure>();
    const known = error.code === CLOCK_ERROR_CODES.invalidDelay;
    // @ts-expect-error -- `ARKI_CLOCK_E003` is retired, so no `ClockError` carries it
    const retired = error.code === 'ARKI_CLOCK_E003';
    void [known, retired];
  });
});
