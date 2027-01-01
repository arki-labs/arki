# @arki/date

> Date and time maths on Temporal values with a small, explicit API.

Adds, compares, formats and parses dates and times without surprises: values never change, and one rule decides how each calculation works. Use it when you work with calendar dates, instants, time zones, durations, business days or relative text.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Public imports](#public-imports)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [The five value types](#the-five-value-types)
- [Quick tour](#quick-tour)
- [Common tasks](#common-tasks)
- [Guides](#guides)
- [Documentation](#documentation)

## Install

```sh
bun add @arki/date
```

```sh
npm install @arki/date
```

Nothing else is required. Each optional subpath needs one more package that you install yourself:

| Subpath | Extra package |
| --- | --- |
| `@arki/date/zod` | `zod` |
| `@arki/date/react` | `react` |
| `@arki/date/orpc` | `@orpc/client` or `superjson` |
| `@arki/date/tanstack` | `@tanstack/react-router` |

Functions that need the current time take a `Clock` from [`@arki/clock`](https://github.com/arki-labs/arki/blob/main/packages/clock/README.md). Install it only if you use the `@arki/date/clock` module: `bun add @arki/clock`.

## Quick start

```ts run
import { add, format, plainDate } from '@arki/date';

const start = plainDate('2026-01-31');
const next = add(start, { months: 1 }); // the 31st does not exist in February, so it clamps

const text = `${String(next)} ${format(next, 'EEEE, MMMM do')}`;
// text is '2026-02-28 Saturday, February 28th'
if (text !== '2026-02-28 Saturday, February 28th') throw new Error(text);
```

### A fuller example

Tell a customer when their order arrives: count business days in the shop's zone, skip public holidays, and move late orders to the next day.

```ts run
import { addBusinessDays, businessCalendar, format, nextBusinessDay, toPlainDate, zoned } from '@arki/date';

const romania = businessCalendar({ holidays: ['2026-12-01', '2026-12-25'] });

// Friday 27 Nov, 19:00 in Bucharest. After a 15:00 cut-off the order ships the next business day.
const placed = zoned('2026-11-27T17:00:00Z', 'Europe/Bucharest');
const day = toPlainDate(placed);
const shipsOn = placed.hour >= 15 ? nextBusinessDay(day, romania) : day; // Monday 30 Nov
const arrives = addBusinessDays(shipsOn, 3, romania); // Tue 1 Dec is a holiday

const text = `${String(arrives)} ${format(arrives, 'EEEE, MMMM do')}`;
// text is '2026-12-04 Friday, December 4th'
if (text !== '2026-12-04 Friday, December 4th') throw new Error(text);
```

## When not to use this

- You need recurrence rules (RRULE), natural-language parsing, a holiday database or non-ISO calendars. They are non-goals.
- You need a mutable API, macros or plugins.
- You need a monotonic clock for measuring elapsed time. Use `performance.now()`.
- You only format a date once in a browser and bundle size is tight. `Intl.DateTimeFormat` alone is smaller. This package pulls in `temporal-polyfill` (about 19 kB gzipped) where the runtime has no native `Temporal`.
- You need a different model of "now" per call without passing it in. This package never reads the clock behind your back. Pass a `Clock`, a small object with a `now()` method from `@arki/clock`, so tests can fix the time.

## Runtime support

Runs on Node 22+, Bun, Deno, browsers and edge runtimes. It uses only ECMAScript and `Intl`. The test results are in [docs/runtimes.md](./docs/runtimes.md).

## Public imports

Every module is also a subpath, so you can import `@arki/date/math` instead of the root. The full export list is in [llms.txt](./llms.txt).

| Import | What it is |
| --- | --- |
| `@arki/date` | The core modules in one import: `plainDate`, `zoned`, `add`, `diff`, `format`, `businessCalendar` and more. Not `zod`, `react`, `orpc` or `tanstack`. |
| `@arki/date/types` | The value types, unit and option types, and guards such as `isPlainDate`. |
| `@arki/date/core` | Make values: `plainDate`, `plainDateTime`, `zoned`, `instant`, `fromUnix`, `toISO`, `parseISO`. |
| `@arki/date/interop` | Convert to and from the native `Date`: `fromDate`, `toDate`, `fromPickerDate`. |
| `@arki/date/math` | Date maths: `add`, `sub`, `startOf`, `endOf`, `diff`, `until`. |
| `@arki/date/calendar` | Calendar facts: `dayOfWeek`, `isLeapYear`, `isoWeek`, `age`, `easter`, `weekOf` (week number plus its week-year), `weeksInYear`, `weekRulesFor` (week rules for a locale), `nthWeekdayOfMonth`, `lastWeekdayOfMonth`. |
| `@arki/date/compare` | Compare values: `equals`, `isBefore`, `isSameDay`, `isSameWeek`, `isSameYear`, `isSameQuarter`, `sameInstant` (same moment, whatever the zone), `isBetween`, `min`, `max`, `clamp`. |
| `@arki/date/zone` | Time zones: `inZone`, `reinterpretZone`, `atTime`, `offset`, `isValidTimeZone`. |
| `@arki/date/duration` | Durations: `duration`, `parseDuration`, `addDuration`, `normalizeDuration`, `totalDuration`, `minutes`, `multiplyDuration`, `negateDuration`, `toUnits` (split a duration across units). |
| `@arki/date/interval` | Intervals: `interval`, `contains`, `overlaps`, `intersection`, `mergeIntervals`, `each`, `range`, `symmetricDifference`, `toISOInterval` (`start/end` text). |
| `@arki/date/business` | Business days: `businessCalendar`, `addBusinessDays`, `nextBusinessDay`, `businessDaysBetween`. |
| `@arki/date/format` | Text out: `format` (date-fns tokens), `formatIntl`, `formatRange`, `formatISO`. |
| `@arki/date/parse` | Text in: `parseDate`, `parseDateTime`, `parseZoned`. The inverse of `format`. |
| `@arki/date/relative` | Text like "3 days ago": `relative`, `relativeToNow`. |
| `@arki/date/clock` | Maths that reads a clock you pass in: `now`, `today`, `isToday`, `isPast`. |
| `@arki/date/fluent` | A chainable wrapper: `date`, `DateValue`, `createDateContext`. |
| `@arki/date/zod` | Needs `zod`. Schemas such as `plainDateSchema` and `instantSchema`. |
| `@arki/date/react` | Needs `react`. Hooks `useNow`, `useToday`, `useRelativeTime`. |
| `@arki/date/orpc` | Needs `@orpc/client` or `superjson`. Sends Temporal values over oRPC and SuperJSON. |
| `@arki/date/tanstack` | Needs `@tanstack/react-router`. Serialization adapters for loaders and server functions. |

## Failure behaviour

Parsers return a failure value for bad outside text. Builders throw for a bad value of your own, which is a bug.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `InvalidDateText` from `parseISO`, `parseDate`, `parseDateTime`, `parseZoned` | `date.invalid_text` | The text does not match. `data.reason` says why (`no_match`, `invalid_date`, `not_iso`, ...). `data.input` is the text cut to 64 characters. | Show the user an error. |
| `InvalidNativeDate` from `fromPickerDate` | `date.invalid_native_date` | The `Date` is an Invalid Date. | Treat the picker value as empty. |
| `UnknownTimeZone` from a parser | `date.unknown_time_zone` | The zone name is unknown. | Check names with `isValidTimeZone`. |
| `NotRepresentable` from `toPickerDate` | `date.not_representable` | The zone skipped that day, so no `Date` shows it. `data.date` is the ISO date. | Show the next day, or use another basis. |
| `NoSuchDay` from `nthWeekdayOfMonth` | `date.no_such_day` | The month has no such day, such as a fifth Monday. `data` holds the four arguments. | Use `n = -1` (`lastWeekdayOfMonth`), or another month. |
| `DateError` (a `RangeError`) | `ARKI_DATE_E001` to `ARKI_DATE_E025` (no `E020`, `E023`) | A mistake of your own: a zone-less string given to `zoned`, a reversed range, a bad number, an unknown format token, a time token on a `PlainDate`. | Read `error.remediation`, then fix the call. |
| `DateTypeError` (a `TypeError`) | `ARKI_DATE_E001`, `ARKI_DATE_E002`, `ARKI_DATE_E021`, `ARKI_DATE_E022`, `ARKI_DATE_E025` | Mixed kinds, such as a `PlainDate` compared with an `Instant`. A missing zone argument. | Convert one side first. |
| `RangeError` from Temporal | none | A bad value Temporal refuses: month 13, `2026-02-30`, an unknown time zone. `{ overflow: 'reject' }` or `{ disambiguation: 'reject' }` turned a clamp or a DST choice into an error. `startOf` or `endOf` leave Temporal's range. | Fix the value. |

The thrown codes live in `DATE_ERROR_CODES`. `DateErrorCode` is their union. Match on `error.code`, never on the message. The [agent guide](docs/agent-guide.md#thrown-codes) lists every code with what to do.

```ts run
import { DATE_ERROR_CODES, DateError, InvalidDateText, parseDate, plainDate, zoned } from '@arki/date';

const parsed = parseDate('nope', 'yyyy-MM-dd');
if (!InvalidDateText.is(parsed) || parsed.data.reason !== 'no_match') throw new Error('expected InvalidDateText');
try {
  plainDate('2026-02-30');
  throw new Error('expected a RangeError');
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
}
try {
  zoned('2026-05-20T09:30');
  throw new Error('expected a DateError');
} catch (error) {
  if (!(error instanceof DateError) || error.code !== DATE_ERROR_CODES.missingTimeZone) throw error;
}
```

## Limits

- Overflow clamps. `add(plainDate('2026-01-31'), { months: 1 })` is `2026-02-28`. Subtraction is therefore not always the inverse of addition. Pass `{ overflow: 'reject' }` to throw instead.
- Iteration is bounded. `each`, `range` and `splitByUnit` throw when they would pass `maxItems` (10 000) items. They never truncate silently.
- A DST gap or fold resolves with the `compatible` rule: a skipped 02:30 becomes 03:30, and a repeated 02:30 takes the first. Pass `{ disambiguation }` to choose.
- Adding one day across a DST change moves 23 or 25 elapsed hours. Adding 24 hours is always 24. Use `diffElapsed` for exact time.
- `P1D - PT1H` throws, because a day is not always 24 hours. Give `normalizeDuration` a zoned `relativeTo`.
- The default locale is `en-US`, so a server and a client agree. Pass your app's locale.
- `systemTimeZone()` reads the runtime zone. Never let a server's zone leak into output: pass the user's zone.
- `parseISO` is a legacy door with date-fns semantics: zone-less text is read in local time.
- Temporal holds dates from `-271821-04-19` to `+275760-09-13`. `startOf` and `endOf` throw `RangeError` when the start or end of the unit falls outside that range: `startOf(plainDate('-271821-04-19'), 'year')` and `endOf(plainDate('+275760-09-13'), 'year')` both throw.

## The five value types

| Type            | What it is                            | Use it for                                               |
| --------------- | ------------------------------------- | -------------------------------------------------------- |
| `PlainDate`     | a calendar day, no time, no zone      | birthdays, due dates, holidays, date keys                |
| `PlainDateTime` | a wall-clock date + time, no zone     | "the meeting is at 09:00 local" before the zone is known |
| `ZonedDateTime` | an exact moment shown in an IANA zone | scheduling, display, everything users see                |
| `Instant`       | an exact moment, zone-less            | timestamps, logs, `timestamptz` columns                  |
| `Duration`      | a signed amount of time               | "3 h 20 min", billing periods                            |

They are Temporal's own types; `@arki/date` adds no parallel classes. The only shape it adds is `Interval<T> = { start, end }` (end exclusive).

A `Date` is an instant that _pretends_ to be a calendar date. That is the root of most date bugs (`new Date('2026-05-20')` renders as May 19 in the Americas). Keep `Date` at the edges — DB drivers, pickers, third-party APIs — and convert once with `fromDate` / `toDate` / `fromPickerDate` / `toPickerDate`.

## Quick tour

```ts
import {
  add,
  date,
  diff,
  each,
  format,
  instant,
  interval,
  isWeekend,
  nextBusinessDay,
  overlaps,
  plainDate,
  relative,
  startOf,
  zoned,
} from '@arki/date';

const due = add(plainDate('2026-01-31'), { months: 1 }); // 2026-02-28 (clamped, never March 3)
const monthStart = startOf(zoned(new Date(), 'Europe/Bucharest'), 'month');
diff(plainDate('2026-01-01'), plainDate('2026-12-31'), 'day'); // 364  (to − from)
isWeekend(due) ? nextBusinessDay(due) : due;

format(zoned('2026-10-09T15:37:48+03:00[Europe/Bucharest]'), 'EEEE, MMMM do, yyyy HH:mm');
// "Friday, October 9th, 2026 15:37"
relative(instant('2026-10-09T09:00:00Z'), instant('2026-10-09T12:00:00Z')); // "3 hours ago"

const booking = interval(plainDate('2026-02-09'), plainDate('2026-03-01'));
overlaps(interval(plainDate('2026-01-31'), plainDate('2026-02-10')), booking); // true
[...each(interval(plainDate('2026-01-31'), plainDate('2026-05-01')), { months: 1 })].map(String);
// ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"] — anchored, not drifting

date('2026-01-31T10:00:00Z', { timeZone: 'Europe/Bucharest' })
  .add({ months: 1 })
  .set({ hour: 9, minute: 0 })
  .startOf('minute')
  .format('yyyy-MM-dd HH:mm'); // "2026-02-28 09:00"
```

Two ways to use it: **pure functions** (tree-shakeable, one subpath per module) and the **fluent `date()` wrapper** over `ZonedDateTime` for chains. The fluent form imports everything it delegates to; browser code that needs two operations should import those two.

## Which constructor, and where the zone comes from

| You have                                  | Call                                            | Result                                       |
| ----------------------------------------- | ----------------------------------------------- | -------------------------------------------- |
| `'2026-05-20'`                            | `plainDate(text)`                               | `PlainDate` — no time, no zone               |
| `'2026-05-20T09:30'`                      | `plainDateTime(text)`                           | `PlainDateTime` — wall clock, no zone        |
| `'2026-05-20T09:30'` + a zone             | `zoned(text, 'Europe/Bucharest')`               | that wall clock in that zone                 |
| `'…T06:30:00Z'` or `'…+03:00'`            | `instant(text)`                                 | `Instant` — exact time, no zone              |
| `'…T06:30:00Z'` + a zone                  | `zoned(text, 'Europe/Bucharest')`               | that exact time shown in that zone           |
| `'…+03:00[Europe/Bucharest]'`             | `zoned(text)`                                   | `ZonedDateTime` (zone from the annotation)   |
| a `Date`                                  | `instant(d)` / `zoned(d, zone)` / `fromDate(d)` | exact time; `zoned` adds the zone to show it |
| a `Date` from a picker                    | `fromPickerDate(d, { basis: 'local' })`         | the calendar fields the picker showed        |
| `{ year, month, day, hour }` parts + zone | `zoned(parts, zone, { disambiguation? })`       | DST gaps/folds resolved by `'compatible'`    |

A zone-less string is never guessed into a zone: `zoned('2026-05-20T09:30')` throws and tells you to pass one. `format`/`formatIntl` on an `Instant` or `Date` use `options.timeZone ?? systemTimeZone()`; on a `ZonedDateTime` they use its own zone.

**Server rendering:** never let the server's zone leak into output. Resolve the user's zone and locale once per request and pass them everywhere, or bind them: `const dates = createDateContext({ timeZone: user.timeZone, locale: user.locale })`. `systemTimeZone()` is for client-side code that wants the browser's zone.

## Common tasks

```ts
import {
  addBusinessDays,
  age,
  businessCalendar,
  each,
  endOf,
  formatRange,
  inZone,
  interval,
  isPast,
  plainDate,
  relativeToNow,
  startOf,
  today,
  zoned,
  type Interval,
  type PlainDate,
  type ZonedDateTime,
} from '@arki/date';

import type { Clock } from '@arki/clock';

declare const clock: Clock;
declare const order: { dueAt: string };
declare const user: { birthDate: string };
declare const month: PlainDate;
declare const stay: Interval<PlainDate>;
declare const launch: ZonedDateTime;

// Deadline in business days, skipping Romanian public holidays
const calendar = businessCalendar({ holidays: ['2026-12-01', '2026-12-25'] });
addBusinessDays(plainDate('2026-11-27'), 3, calendar); // 2026-12-03

// Is it overdue? (clock-driven, test with MockClock)
isPast(zoned(order.dueAt, 'Europe/Bucharest'), { clock });

// Age today
age(plainDate(user.birthDate), today({ clock, timeZone: 'Europe/Bucharest' }));

// A month grid (Monday-first weeks)
[...each(interval(startOf(month, 'week'), endOf(month, 'week')), { days: 1 })];

// "May 20 – 24, 2026"
formatRange(stay.start, stay.end, { dateStyle: 'medium' });

// "09:00 in Tokyo" as seen from Bucharest
inZone(zoned('2026-05-20T09:00', 'Asia/Tokyo'), 'Europe/Bucharest'); // 03:00+03:00

// Countdown text: "in 3 days" / "tomorrow"
relativeToNow(launch, { numeric: 'auto', clock });
```

## Policies (the whole package follows the same rules)

- **Overflow clamps.** `add`, `sub` and `set` constrain out-of-range fields (`Jan 31 + 1 month = Feb 28`). Pass `{ overflow: 'reject' }` to throw instead. Subtraction is therefore not always the inverse of addition.
- **Calendar vs elapsed.** On a `ZonedDateTime`, days/weeks/months/years move the wall clock, hours and below move the instant. Adding one day across a DST change is 23 or 25 elapsed hours; adding 24 hours is always 24. `diffElapsed` counts exact time (a day is 24 h there); `diff` counts calendar units.
- **`diff(from, to)` is `to − from`.** Positive means forward. Whole units truncate toward zero; `{ fractional: true }` gives the exact total anchored at `from`.
- **DST gaps and folds** resolve with Temporal's `compatible` rule (a skipped 02:30 becomes 03:30; a repeated 02:30 takes the first). Every constructor and `set` accepts `{ disambiguation: 'earlier' | 'later' | 'reject' }`.
- **Weeks are ISO by default** (Monday start, week 1 contains January 4). Pass `{ week: SUNDAY_WEEK }` or your own `WeekRules`.
- **No hidden now, no hidden zone.** Time comes from an `@arki/clock` `Clock` passed in (or `SystemClock`). Functions that need a zone take it explicitly; `today()`/`nowIn()` default to the runtime zone and say so — pass it when rendering on both server and client.
- **Default locale is `en-US`** so server and client agree. Pass your app's locale.
- **Half-open intervals.** `[start, end)` everywhere; touching intervals do not overlap; `union` returns sorted disjoint pieces and never bridges a gap.
- **Fail loud.** Invalid input throws `RangeError` at construction; mixed kinds throw `TypeError`; unknown format tokens throw. Outside text goes through a `parse*` function, which returns a typed failure instead.

## Guides

Longer how-tos live in [docs/guides.md](./docs/guides.md): durations, intervals, testing time, format tokens, parsing text, validating input with `zod`, React, oRPC and SuperJSON, loaders and server functions, and pickers and `Date`.

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks, rules that bite, errors.
- [llms.txt](./llms.txt): the index an agent reads first.
- [Changelog](./CHANGELOG.md).

## Support

Report a bug or ask a question at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Include the input, the zone and the result you expected.


## License

MIT — see [LICENSE](./LICENSE).
