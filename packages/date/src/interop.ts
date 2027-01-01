/**
 * The native `Date` boundary. `Date` stays at the edges (DB drivers, pickers,
 * third-party APIs); inside, values are Temporal. Two different conversions
 * exist on purpose: `fromDate` keeps the *instant*, `fromPickerDate` keeps the
 * *calendar fields* a picker showed the user.
 */

import type { UnknownTimeZone } from './failures.js';
import type { Instant, PlainDate, Timeline } from './types.js';
import { instant, plainDate } from './core.js';
import { InvalidNativeDate, unknownTimeZone } from './failures.js';
import { isValidTimeZone } from './internal/system-zone.js';
import { DATE_ERROR_CODES, DateError } from './errors.js';

/** The instant a `Date` represents. */
export function fromDate(value: Date): Instant {
  return instant(value);
}

/** A fresh mutable `Date` at the same instant (sub-millisecond precision truncated). */
export function toDate(value: Timeline | Date): Date {
  return value instanceof Date ? new Date(value) : new Date(value.epochMilliseconds);
}

/**
 * Which clock a `Date`'s calendar fields were chosen in. Browser pickers that
 * build `new Date(y, m, d)` use `local`; APIs that build `Date.UTC(...)` use `utc`.
 */
export type DateBasis =
  { readonly basis: 'local' } | { readonly basis: 'utc' } | { readonly basis: 'zone'; readonly timeZone: string };

const LOCAL: DateBasis = { basis: 'local' };

/**
 * The calendar date a picker selected, read from the `Date`'s fields in the stated basis.
 * A picker's `Date` is outside input, so this never throws on it: an Invalid Date returns
 * `InvalidNativeDate`, and an unknown `timeZone` returns `UnknownTimeZone`.
 */
export function fromPickerDate(value: Date, basis: DateBasis = LOCAL): PlainDate | InvalidNativeDate | UnknownTimeZone {
  if (Number.isNaN(value.getTime())) return InvalidNativeDate({ reason: 'invalid_date' });
  if (basis.basis === 'zone' && !isValidTimeZone(basis.timeZone)) return unknownTimeZone(basis.timeZone);
  // Every valid Date fits a Temporal date in every basis (the PlainDate range is a day wider than Date's on each side).
  return pickerFields(value, basis);
}

function pickerFields(value: Date, basis: DateBasis): PlainDate {
  switch (basis.basis) {
    case 'local': {
      return plainDate({ year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() });
    }
    case 'utc': {
      return plainDate({ year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, day: value.getUTCDate() });
    }
    case 'zone': {
      return instant(value).toZonedDateTimeISO(basis.timeZone).toPlainDate();
    }
  }
}

/**
 * A `Date` whose fields in the stated basis show the given calendar date
 * (first valid time of that day). Throws if the day does not exist in that
 * basis (a zone that skipped the date).
 */
export function toPickerDate(value: PlainDate, basis: DateBasis = LOCAL): Date {
  let result: Date;
  switch (basis.basis) {
    case 'local': {
      result = new Date(2000, 0, 1, 0, 0, 0, 0);
      result.setFullYear(value.year, value.month - 1, value.day);
      break;
    }
    case 'utc': {
      result = new Date(0);
      result.setUTCFullYear(value.year, value.month - 1, value.day);
      break;
    }
    case 'zone': {
      result = toDate(value.toZonedDateTime({ timeZone: basis.timeZone }));
      break;
    }
  }
  if (!pickerFields(result, basis).equals(value)) {
    throw new DateError(
      DATE_ERROR_CODES.notRepresentable,
      `${value.toString()} cannot be represented as a Date in the ${basis.basis} basis`,
      'Use another basis, or pick a day that exists in the zone.',
    );
  }
  return result;
}

export { systemTimeZone } from './internal/system-zone.js';
