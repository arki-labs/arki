/**
 * Postgres columns that read and write `@arki/date` values instead of `Date`.
 *
 * - `plainDate(name)` — a `date` column ↔ `PlainDate`: a calendar date with no
 *   time and no zone, so nothing can shift it across midnight.
 * - `instant(name)` — a `timestamp with time zone` column ↔ `Instant`.
 * - `instant(name, { withTimezone: false })` — an existing `timestamp` column
 *   ↔ `Instant`, with the stored wall clock read as UTC. This is Drizzle's own
 *   convention for `timestamp(name)`, so switching a column to it changes the
 *   TypeScript type and nothing in the database.
 *
 * Both columns declare Drizzle's `:string` codecs, so every driver (node-postgres,
 * postgres.js, PGlite, Bun SQL) hands back Postgres text and one strict parser
 * covers them all. BC dates round-trip: Temporal writes them as signed ISO years
 * (`-000043-03-15`) and Postgres as `0044-03-15 BC`, and the codec converts both
 * ways. Values Temporal cannot hold (`infinity`, malformed text) cannot become a
 * wrong date. Drizzle's `fromDriver` cannot return a failure, so the
 * codec throws an `UnexpectedFailure` whose `failure` is `StoredValueUnreadable`
 * (`db.stored_value_unreadable`); never a raw `RangeError`.
 *
 * A raw `sql` selection mapped with `.mapWith(column)` skips the codec, and Bun
 * SQL then returns a `Date`. That is accepted too: Bun reads `timestamptz` as
 * the exact moment, `timestamp` as its UTC wall clock and `date` as UTC
 * midnight, the same meanings the text parser uses (milliseconds only).
 *
 * There is no `ZonedDateTime` column: Postgres stores no zone. Keep the zone in
 * its own `text` column and project on read with `zoned(instant, zone)`.
 */

import { customType } from 'drizzle-orm/pg-core';

import type { Instant, PlainDate } from '@arki/date/types';
import { Temporal } from '@arki/date/types';
import { UnexpectedFailure } from '@arki/failure';

import { StoredValueUnreadable } from './errors.js';

/** Ends with the UTC offset Postgres prints for `timestamptz` (`+03`, `+05:30`, `+01:44:24`) or `Z`. */
const HAS_OFFSET = /(?:[+-]\d{2}(?::?\d{2}){0,2}|Z)$/i;

/** Postgres ends a BC value with ` BC`, after any offset: `0044-03-15 BC`, `0486-01-01 01:44:24+01:44:24 BC`. */
const BC_SUFFIX = / BC$/i;
/** The leading year of ISO text: four digits, or a sign and six digits (`-000043`, `+010000`). */
const ISO_YEAR = /^(?:[+-]\d{6}|\d{4})(?=-)/;
/** The leading year of Postgres text: four or more digits. */
const POSTGRES_YEAR = /^\d{4,}(?=-)/;

/**
 * Temporal ISO text → Postgres input text. ISO counts 1 BC as year 0 and 44 BC
 * as year -43; Postgres has no year 0 and writes `0044 … BC`. Years from 1 on
 * pass through unchanged.
 */
function isoToPostgresYear(iso: string): string {
  const year = ISO_YEAR.exec(iso)?.[0];
  if (year === undefined || Number(year) > 0) return iso;
  return `${String(1 - Number(year)).padStart(4, '0')}${iso.slice(year.length)} BC`;
}

/** Postgres output text → Temporal ISO text: `0044-03-15 BC` becomes `-000043-03-15`. Text without ` BC` passes through. */
function postgresToIsoYear(text: string): string {
  if (!BC_SUFFIX.test(text)) return text;
  const body = text.replace(BC_SUFFIX, '');
  const year = POSTGRES_YEAR.exec(body)?.[0];
  if (year === undefined) return text;
  const isoYear = 1 - Number(year);
  const isoYearText = isoYear === 0 ? '0000' : `-${String(-isoYear).padStart(6, '0')}`;
  return `${isoYearText}${body.slice(year.length)}`;
}

/** Drizzle's `fromDriver` cannot return a failure, so the codec throws the typed failure, never a raw `RangeError`. */
function unsupported(kind: 'date' | 'timestamp', text: string, cause: unknown): UnexpectedFailure {
  return new UnexpectedFailure(StoredValueUnreadable({ kind }, { cause: new RangeError(`cannot read ${kind} "${text}"`, { cause }) }));
}

/** `PlainDate` → `YYYY-MM-DD`, or `YYYY-MM-DD BC` before year 1. */
export function plainDateToDriver(value: PlainDate): string {
  return isoToPostgresYear(value.toString());
}

/** Postgres `date` text (or a `Date` at UTC midnight, from Bun SQL) → `PlainDate`. */
export function plainDateFromDriver(text: string | Date): PlainDate {
  if (text instanceof Date) {
    return Temporal.PlainDate.from({
      year: text.getUTCFullYear(),
      month: text.getUTCMonth() + 1,
      day: text.getUTCDate(),
    });
  }
  try {
    return Temporal.PlainDate.from(postgresToIsoYear(text));
  } catch (error) {
    throw unsupported('date', text, error);
  }
}

/** `Instant` → ISO text with `Z` (and ` BC` before year 1). A `timestamp` column ignores the `Z` and stores the UTC wall clock. */
export function instantToDriver(value: Instant): string {
  return isoToPostgresYear(value.toString());
}

/**
 * Postgres `timestamptz` or `timestamp` text → `Instant`. The two are told apart
 * by format, not guessed: `timestamptz` text always ends in an offset and
 * `timestamp` text never does; the latter is read as UTC. A `Date` (Bun SQL,
 * raw selections) is taken as the exact moment it holds.
 */
export function instantFromDriver(text: string | Date): Instant {
  if (text instanceof Date) return Temporal.Instant.fromEpochMilliseconds(text.getTime());
  const iso = postgresToIsoYear(text).replace(' ', 'T');
  try {
    if (HAS_OFFSET.test(iso)) return Temporal.Instant.from(iso);
    return Temporal.PlainDateTime.from(iso).toZonedDateTime('UTC').toInstant();
  } catch (error) {
    throw unsupported('timestamp', text, error);
  }
}

/** A `date` column holding a `PlainDate`. */
export const plainDate = customType<{ data: PlainDate; driverData: string }>({
  dataType() {
    return 'date';
  },
  codec: 'date:string',
  toDriver: plainDateToDriver,
  fromDriver: plainDateFromDriver,
});

export type InstantColumnConfig = Readonly<{
  /** `true` (default): `timestamp with time zone`. `false`: an existing `timestamp` column, read as UTC. */
  withTimezone?: boolean;
  /** Fractional-second digits stored, 0–6. Default: Postgres's 6. */
  precision?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
}>;

/** A `timestamp with time zone` (or, opted in, `timestamp`) column holding an `Instant`. */
export const instant = customType<{ data: Instant; driverData: string; config: InstantColumnConfig }>({
  dataType(config) {
    const precision = config?.precision === undefined ? '' : `(${config.precision})`;
    return config?.withTimezone === false ? `timestamp${precision}` : `timestamp${precision} with time zone`;
  },
  codec: config => (config?.withTimezone === false ? 'timestamp:string' : 'timestamptz:string'),
  toDriver: instantToDriver,
  fromDriver: instantFromDriver,
});

/** The builder `instant(name)` returns. */
export type PgInstantBuilder = ReturnType<typeof instant>;
