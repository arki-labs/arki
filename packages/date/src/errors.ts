/**
 * Mistakes in how this package is used are thrown with a stable `code`.
 * Match on the code, never on the message.
 *
 * These are bugs in the calling code (a bad value of your own, a missing
 * option), so they are thrown, not returned. Bad outside text is a returned
 * failure instead: see `InvalidDateText` in `./failures.ts`.
 *
 * Most are thrown as a {@link DateError}, which is a `RangeError`. Mixed kinds
 * and wrong types are thrown as a {@link DateTypeError}, which is a `TypeError`.
 * Both carry `code` and `remediation`.
 */

/** Stable error codes of `@arki/date`. */
export const DATE_ERROR_CODES = {
  /**
   * Two values of different kinds were mixed, such as a `PlainDate` compared with an `Instant`.
   *
   * @fix Convert one side with `toPlainDate`, `toInstant` or `inZone` so both are the same kind.
   * @verify bun run test -- src/errors.test.ts
   */
  mixedKinds: 'ARKI_DATE_E001',
  /**
   * The call needs a time zone and none was given: `zoned` on text with no zone, an `Instant` bucketed by a calendar unit, or two zones compared by calendar unit.
   *
   * @fix Pass a time zone (a second argument or the `timeZone` option), or project the `Instant` with `inZone` first.
   * @verify bun run test -- src/errors.test.ts
   */
  missingTimeZone: 'ARKI_DATE_E002',
  /**
   * A `PlainDate` has no time of day, but the call asked for a time unit, a time token or a time option.
   *
   * @fix Use a date unit (day, week, month, year), or turn the value into a `PlainDateTime` or `ZonedDateTime` first.
   * @verify bun run test -- src/errors.test.ts
   */
  noTimeOfDay: 'ARKI_DATE_E003',
  /**
   * A value with no time zone (`PlainDate`, `PlainDateTime`) got a `timeZone` option, a zone token or a `timeZoneName` option.
   *
   * @fix Drop the zone option or token, or give a `ZonedDateTime` or an `Instant`.
   * @verify bun run test -- src/errors.test.ts
   */
  noTimeZone: 'ARKI_DATE_E004',
  /**
   * Two time zones that must match do not: a `timeZone` option unlike the `ZonedDateTime`'s zone, or range ends in different zones.
   *
   * @fix Drop the `timeZone` option, or move one value with `withTimeZone` so both use the same zone.
   * @verify bun run test -- src/errors.test.ts
   */
  zoneMismatch: 'ARKI_DATE_E005',
  /**
   * A start came after its end: `interval`, `isBetween`, `clamp` or `age` got its bounds the wrong way round.
   *
   * @fix Pass the earlier value first, or sort the two bounds before the call.
   * @verify bun run test -- src/errors.test.ts
   */
  reversedRange: 'ARKI_DATE_E006',
  /**
   * A native `Date` is an Invalid Date (its time is `NaN`).
   *
   * @fix Check the `Date` before the call; read picker values with `fromPickerDate`, which returns a failure.
   * @verify bun run test -- src/errors.test.ts
   */
  invalidDateObject: 'ARKI_DATE_E007',
  /**
   * A builder got ISO text of the wrong shape: a timestamp given to `plainDate`, an offset given to `plainDateTime`, or a date-only string given to `date()`.
   *
   * @fix Use the builder that matches the text (`plainDate`, `plainDateTime`, `instant`, `zoned`), or read outside text with a `parse*` function.
   * @verify bun run test -- src/errors.test.ts
   */
  wrongTextShape: 'ARKI_DATE_E008',
  /**
   * A number argument is not allowed: not an integer, not finite, out of its range, or not an ISO weekday (1 to 7).
   *
   * @fix Pass a number in the range the message names.
   * @verify bun run test -- src/errors.test.ts
   */
  invalidNumber: 'ARKI_DATE_E009',
  /**
   * `multiplyDuration` produced a field that is not a safe integer.
   *
   * @fix Use a smaller factor, or a larger unit in the duration.
   * @verify bun run test -- src/errors.test.ts
   */
  durationOverflow: 'ARKI_DATE_E010',
  /**
   * A business calendar has all seven days as weekend, so no day is a business day.
   *
   * @fix Leave at least one weekday out of `weekend`.
   * @verify bun run test -- src/errors.test.ts
   */
  noBusinessDays: 'ARKI_DATE_E011',
  /**
   * A `format` or `parse*` pattern has a letter token this package does not support.
   *
   * @fix Use a supported token, or wrap literal text in single quotes.
   * @verify bun run test -- src/errors.test.ts
   */
  unsupportedToken: 'ARKI_DATE_E012',
  /**
   * A `parse*` pattern cannot name one value: it lacks a year, month or day token, mixes day of year with month or day, has a 12-hour token without AM/PM, or has an offset outside `parseZoned`.
   *
   * @fix Add the missing token or remove the conflicting one; use `parseZoned` for text with an offset.
   * @verify bun run test -- src/errors.test.ts
   */
  invalidPattern: 'ARKI_DATE_E013',
  /**
   * Converting between months, days and hours needs a date to anchor it, and none was given.
   *
   * @fix Pass `relativeTo`, or use `normalizeDuration(d, { relativeTo })` on both durations first.
   * @verify bun run test -- src/errors.test.ts
   */
  needsRelativeTo: 'ARKI_DATE_E014',
  /**
   * The `units` list of `toUnits` or `humanizeDuration` is empty, repeats a unit, or is not ordered from largest to smallest.
   *
   * @fix Pass distinct units from largest to smallest, such as `['hour', 'minute']`.
   * @verify bun run test -- src/errors.test.ts
   */
  invalidUnits: 'ARKI_DATE_E015',
  /**
   * Rounding to a calendar unit (day, week, month, quarter, year) got an `increment` other than 1.
   *
   * @fix Drop `increment` for calendar units, or round to a time unit.
   * @verify bun run test -- src/errors.test.ts
   */
  unsupportedIncrement: 'ARKI_DATE_E016',
  /**
   * This runtime's `Intl` lacks a feature the call needs (`RelativeTimeFormat`, `ListFormat`, `DurationFormat`, `formatRange`, zone names or locale words).
   *
   * @fix Use a runtime with full `Intl` data, load an `Intl` polyfill, or use the call that does not need it (`humanizeDuration`, numeric offset tokens).
   * @verify bun run test -- src/errors.test.ts
   */
  runtimeUnsupported: 'ARKI_DATE_E017',
  /**
   * An iteration (`each`, `range`, `splitByUnit`) would yield more than `maxItems` values.
   *
   * @fix Raise `maxItems`, use a larger step, or use a shorter interval.
   * @verify bun run test -- src/errors.test.ts
   */
  tooManyItems: 'ARKI_DATE_E018',
  /**
   * An iteration step does not move forward: every step field is zero, or a step lands on or before the last value.
   *
   * @fix Give the step at least one positive field.
   * @verify bun run test -- src/errors.test.ts
   */
  noProgress: 'ARKI_DATE_E019',
  /**
   * `toPickerDate` got a day that the zone skipped, so no native `Date` shows it.
   *
   * @fix Use another basis (`local` or `utc`), or pick the next day that exists in the zone.
   * @verify bun run test -- src/errors.test.ts
   */
  notRepresentable: 'ARKI_DATE_E020',
  /**
   * An oRPC or SuperJSON codec got a wire value that is not ISO text.
   *
   * @fix Register the same `@arki/date/orpc` serializers on both the client and the server.
   * @verify bun run test -- src/errors.test.ts
   */
  invalidWireValue: 'ARKI_DATE_E021',
  /**
   * A `DateValue` was coerced to a number (`+value`, `Number(value)`, `a - b`).
   *
   * @fix Read `toInstant().epochMilliseconds`, or use `diff` to subtract.
   * @verify bun run test -- src/errors.test.ts
   */
  numberCoercion: 'ARKI_DATE_E022',
  /**
   * `nthWeekdayOfMonth` asked for a day the month does not have, such as a fifth Monday.
   *
   * @fix Ask for the last one with `n = -1`, or check another month.
   * @verify bun run test -- src/errors.test.ts
   */
  noSuchDay: 'ARKI_DATE_E023',
  /**
   * A value in a calendar other than ISO 8601 reached a call defined only for the ISO calendar.
   *
   * @fix Convert the value with `withCalendar('iso8601')` first.
   * @verify bun run test -- src/errors.test.ts
   */
  nonIsoCalendar: 'ARKI_DATE_E024',
  /**
   * An internal check of `@arki/date` failed. This is a bug in the package, not in your code.
   *
   * @fix Report the call and its inputs as an issue on `arki-labs/arki`.
   * @verify bun run test -- src/errors.test.ts
   */
  internal: 'ARKI_DATE_E025',
} as const;

/** The code of a {@link DateError} or a {@link DateTypeError}. */
export type DateErrorCode = (typeof DATE_ERROR_CODES)[keyof typeof DATE_ERROR_CODES];

/** A coded mistake in how `@arki/date` is used: a bad value or option of your own. It is a `RangeError`. */
export class DateError extends RangeError {
  readonly code: DateErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: DateErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'DateError';
    this.code = code;
    this.remediation = remediation;
  }
}

/** A coded mix of values of different kinds, or a value of the wrong type. It is a `TypeError`. */
export class DateTypeError extends TypeError {
  readonly code: DateErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: DateErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'DateTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}
