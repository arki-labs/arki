/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 2, no hidden now: the `clock` option is optional and falls back to the system clock;
 * - law 4, overflow clamps and `reject` throws: a runtime choice inside Temporal;
 * - law 6, half-open intervals: a rule about values, not about types;
 * - law 7, lazy and bounded iteration: `maxItems` is a runtime count;
 * - law 9, the default locale: a default value;
 * - law 10, the runtime floor: which engine runs the code;
 * - laws 12 and 13, the date-fns comparison and the benchmark numbers: how the package is worked on.
 *
 * Partly held: law 3 only for the zone argument of `inZone` and `reinterpretZone` (zone-less text
 * given to `zoned` throws at run time), law 5 only for which units a kind takes, and law 8 only
 * for the returned failures and for mixed kinds in `diff`.
 */
import { describe, expectTypeOf, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { PlainDate, Temporal } from './index.js';
import * as root from './index.js';
import { diff, diffElapsed, inZone, instant, nthWeekdayOfMonth, parseDate, plainDate, toPickerDate } from './index.js';
import * as orpc from './orpc.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const day = plainDate('2026-05-20');
const moment = instant('2026-05-20T10:00:00Z');

describe('the laws the compiler holds', () => {
  it("law 1: a builder returns Temporal's own type, not a parallel class", () => {
    expectTypeOf(day).toEqualTypeOf<Temporal.PlainDate>();
    // @ts-expect-error -- the value is Temporal's PlainDate, not a look-alike shape of the package
    expectTypeOf(day).toEqualTypeOf<{ readonly year: number; readonly month: number; readonly day: number }>();
  });

  it('law 3: a function that needs a zone takes it as an argument', () => {
    inZone(moment, 'Europe/Bucharest');
    // @ts-expect-error -- no zone argument: the runtime zone is never guessed
    inZone(moment);
  });

  it('law 5: an Instant takes no calendar unit, and diffElapsed counts no months', () => {
    diff(moment, moment, 'hour');
    // @ts-expect-error -- a month is a calendar unit; an Instant has no wall clock to move
    diff(moment, moment, 'month');
    diffElapsed(moment, moment, 'day');
    // @ts-expect-error -- diffElapsed counts exact time; a month has no fixed length
    diffElapsed(moment, moment, 'month');
  });

  it('law 8: a parser returns a failure that must be narrowed, and mixed kinds do not compile', () => {
    const parsed = parseDate('2026-05-20', 'yyyy-MM-dd');
    // @ts-expect-error -- the result may be InvalidDateText, so it is not a PlainDate yet
    const unchecked: PlainDate = parsed;
    void unchecked;
    if (!isFailure(parsed)) expectTypeOf(parsed).toEqualTypeOf<PlainDate>();

    // A day that may not exist is a returned failure too.
    const fifthMonday = nthWeekdayOfMonth(2026, 5, 5, 1);
    // @ts-expect-error -- the result may be NoSuchDay
    fifthMonday.add({ days: 1 });
    if (!isFailure(fifthMonday)) fifthMonday.add({ days: 1 });
    const picked = toPickerDate(day);
    // @ts-expect-error -- the result may be NotRepresentable
    picked.getTime();
    if (!isFailure(picked)) picked.getTime();

    diff(day, day, 'day');
    // @ts-expect-error -- a PlainDate and an Instant are different kinds
    diff(day, moment, 'day');
  });

  it('law 11: the optional subpaths are not re-exported from the root', () => {
    void orpc.temporalJsonSerializers;
    // @ts-expect-error -- the oRPC codecs live only in @arki/date/orpc
    void root.temporalJsonSerializers;
  });
});
