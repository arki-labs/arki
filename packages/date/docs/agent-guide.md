# @arki/date for agents

The long form of [llms.txt](../llms.txt). When they disagree, `src/index.ts` wins.

## The model

1. Five value types: `PlainDate` (a day), `PlainDateTime` (a wall clock), `ZonedDateTime` (an exact moment in a zone), `Instant` (an exact moment) and `Duration`.
2. Pure functions, one subpath per module. `date(...)` from `/fluent` wraps a `ZonedDateTime` for chains.
3. A `Date` is an instant that pretends to be a calendar date. Convert at the edge with `fromDate`, `toDate`, `fromPickerDate` and `toPickerDate`.
4. Time comes from a `Clock` you pass. The zone comes from an argument.
5. Parsers return, builders throw. `parse*` and `fromPickerDate` return a typed failure for bad outside input. `toPickerDate` and `nthWeekdayOfMonth` return one for a day that does not exist. Builders throw `RangeError` on a bad value of your own. The package's own throws carry a stable `code` (see Errors).

## Task map

### Count business days with holidays

1. Build a calendar once: `businessCalendar({ holidays: [...] })`.
2. Call `addBusinessDays(plainDate(...), n, calendar)`.
3. Read the order day in the shop's zone first (`zoned`, then `toPlainDate`).

The tested version is `examples/delivery-estimate.ts` in the repository.

```ts run
import { addBusinessDays, businessCalendar, plainDate } from '@arki/date';

const calendar = businessCalendar({ holidays: ['2026-12-01', '2026-12-25'] });
const due = addBusinessDays(plainDate('2026-11-27'), 3, calendar);
if (String(due) !== '2026-12-03') throw new Error(String(due));
```

### Add a month without surprises

1. Use `add(value, { months: 1 })`. It clamps: Jan 31 plus one month is Feb 28.
2. Pass `{ overflow: 'reject' }` when a clamp would be a bug.

```ts run
import { add, plainDate } from '@arki/date';

if (String(add(plainDate('2026-01-31'), { months: 1 })) !== '2026-02-28') throw new Error('clamp');
```

### Show a moment in the user's zone

1. Make an `Instant` from the stored value.
2. Call `inZone(value, user.timeZone)` or `zoned(value, user.timeZone)`.
3. Format with `format(value, 'yyyy-MM-dd HH:mm')` or `formatIntl(value, { dateStyle: 'long', locale })`.

### Test code that depends on time

1. Take a `clock` option or parameter. Pass `SystemClock` in production.
2. In the test, pass a `MockClock` from `@arki/clock` and call `advance`.
3. Do not look for a global `setTestNow`. There is none.

### Parse user text

1. Use `parseDate(text, 'yyyy-MM-dd')`. Bad text returns `InvalidDateText`; check it with `InvalidDateText.is(result)` or `isFailure(result)` and show `result.data.reason`.
2. For ISO text in many shapes, use `parseISO`. Zone-less text is read in local time. Bad text returns `InvalidDateText` with reason `not_iso`.
3. A zone name from outside goes to `parseZoned` or `parseISO`, which return `UnknownTimeZone`. Before passing one to `zoned` or `inZone`, check it with `isValidTimeZone`.

### Send values over the wire

1. oRPC and SuperJSON: register the codecs from `@arki/date/orpc` on both ends.
2. TanStack Start: register `temporalSerializationAdapters` from `@arki/date/tanstack` once.
3. Validation: use the schemas in `@arki/date/zod`.

## Rules that bite

- `new Date('2026-05-20')` is May 19 in the Americas. Keep `Date` at the edges.
- `zoned('2026-05-20T09:30')` throws. Pass a zone.
- `diff(from, to)` is `to - from`. Whole units truncate toward zero.
- `diff` counts calendar units. `diffElapsed` counts exact time.
- Weeks start on Monday and week 1 holds January 4, unless you pass `{ week: SUNDAY_WEEK }`.
- Intervals are half-open. `each` throws past `maxItems`.
- Never let the server's zone leak into output. Pass the user's zone and locale.
- The optional subpaths are not in the root: import `@arki/date/zod`, `/react`, `/orpc`, `/tanstack`.

## Errors

| Code                       | Meaning                                                                | What to do                                                    |
| -------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------- |
| `date.invalid_text`        | `InvalidDateText`: a parser refused the text. `data.reason` says why.  | Ask for the text again or use another pattern.                |
| `date.invalid_native_date` | `InvalidNativeDate`: `fromPickerDate` got an Invalid Date.             | Reject the value or ask for another date.                     |
| `date.unknown_time_zone`   | `UnknownTimeZone`: a parser got a zone name the runtime does not know. | Ask for an IANA name or an offset.                            |
| `date.not_representable`   | `NotRepresentable`: `toPickerDate` got a day the zone skipped.         | Show the next day that exists, or use another basis.          |
| `date.no_such_day`         | `NoSuchDay`: `nthWeekdayOfMonth` asked for a day the month lacks.      | Use `n = -1` (`lastWeekdayOfMonth`), or check another month.  |
| `RangeError`               | A Temporal builder got a bad value of your own (month 13, an unknown zone), or `reject` was chosen. It has no code. | Fix the value, or read outside text with a `parse*` function. |

### Thrown codes

Mistakes in how the package is used throw with a stable `code` from `DATE_ERROR_CODES`. Match on `error.code`, never on the message. Most throw a `DateError`, which is a `RangeError`. Mixed kinds and wrong types throw a `DateTypeError`, which is a `TypeError`. Both carry `remediation`, one sentence on what to do. `DateErrorCode` is the union of the codes.

| Code             | Key                    | What happened                                                                              | What to do                                                        |
| ---------------- | ---------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `ARKI_DATE_E001` | `mixedKinds`           | Two values of different kinds were mixed.                                                  | Convert one with `toPlainDate`, `toInstant` or `inZone`.          |
| `ARKI_DATE_E002` | `missingTimeZone`      | The call needs a time zone and got none.                                                   | Pass a zone, or project the `Instant` with `inZone` first.        |
| `ARKI_DATE_E003` | `noTimeOfDay`          | A `PlainDate` got a time unit, token or option.                                            | Use a date unit, or use a `PlainDateTime`.                        |
| `ARKI_DATE_E004` | `noTimeZone`           | A value with no zone got a zone option or token.                                           | Drop the zone option or token.                                    |
| `ARKI_DATE_E005` | `zoneMismatch`         | Two zones that must match do not.                                                          | Drop `timeZone`, or move one value with `withTimeZone`.           |
| `ARKI_DATE_E006` | `reversedRange`        | A start came after its end.                                                                | Pass the earlier value first.                                     |
| `ARKI_DATE_E007` | `invalidDateObject`    | A native `Date` is an Invalid Date.                                                        | Check the `Date` first, or read it with `fromPickerDate`.         |
| `ARKI_DATE_E008` | `wrongTextShape`       | A builder got ISO text of the wrong shape.                                                 | Use the builder that matches the text.                            |
| `ARKI_DATE_E009` | `invalidNumber`        | A number is not an integer, not finite, out of range, or not a weekday.                    | Pass a number in the range the message names.                     |
| `ARKI_DATE_E010` | `durationOverflow`     | `multiplyDuration` made a field too large.                                                 | Use a smaller factor.                                             |
| `ARKI_DATE_E011` | `noBusinessDays`       | All seven days are weekend.                                                                | Leave at least one weekday out of `weekend`.                      |
| `ARKI_DATE_E012` | `unsupportedToken`     | A pattern has an unknown letter token.                                                     | Use a supported token, or quote literal text.                     |
| `ARKI_DATE_E013` | `invalidPattern`       | A `parse*` pattern cannot name one value.                                                  | Add the missing token; use `parseZoned` for offsets.              |
| `ARKI_DATE_E014` | `needsRelativeTo`      | Months, days and hours were mixed with no anchor date.                                     | Pass `relativeTo`.                                                |
| `ARKI_DATE_E015` | `invalidUnits`         | A `units` list is empty, repeats a unit, or is out of order.                               | List distinct units from largest to smallest.                     |
| `ARKI_DATE_E016` | `unsupportedIncrement` | A calendar unit got an `increment` other than 1.                                           | Drop `increment` for calendar units.                              |
| `ARKI_DATE_E017` | `runtimeUnsupported`   | The runtime's `Intl` lacks a feature the call needs.                                       | Use a fuller runtime or a polyfill, or the call that needs less.  |
| `ARKI_DATE_E018` | `tooManyItems`         | An iteration passed `maxItems`.                                                            | Raise `maxItems` or use a larger step.                            |
| `ARKI_DATE_E019` | `noProgress`           | An iteration step does not move forward.                                                   | Give the step a positive field.                                   |
| `ARKI_DATE_E021` | `invalidWireValue`     | An oRPC codec got a wire value that is not text, or text of the wrong type.               | Register the same serializers on client and server.               |
| `ARKI_DATE_E022` | `numberCoercion`       | A `DateValue` was turned into a number.                                                    | Read `toInstant().epochMilliseconds`.                             |
| `ARKI_DATE_E024` | `nonIsoCalendar`       | A non-ISO calendar value reached an ISO-only call.                                         | Convert with `withCalendar('iso8601')`.                           |
| `ARKI_DATE_E025` | `internal`             | An internal check failed. It is a bug in `@arki/date`.                                     | Report the call and its inputs.                                   |

Check a fix with `bun run test -- src/errors.test.ts`.

## Verify

```sh
bun run test
bun run test:docs
bun ../../tooling/library/src/llms.ts --check
```
