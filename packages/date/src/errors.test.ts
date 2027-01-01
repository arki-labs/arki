import { StandardRPCJsonSerializer } from '@orpc/client/standard';
import { describe, expect, it } from 'vitest';

import type { DateErrorCode } from './index.js';
import { weekdayOfEpochDay } from './internal/days.js';
import {
  age,
  businessCalendar,
  clamp,
  DATE_ERROR_CODES,
  date,
  DateError,
  DateTypeError,
  diff,
  duration,
  each,
  equals,
  floor,
  format,
  formatRange,
  fromMillis,
  instant,
  interval,
  isSame,
  multiplyDuration,
  nthWeekdayOfMonth,
  parseDate,
  plainDate,
  plainDateTime,
  quarter,
  relative,
  subDuration,
  Temporal,
  toPickerDate,
  toUnits,
  zoned,
} from './index.js';
import { temporalJsonSerializers } from './orpc.js';

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return expect.unreachable('expected the call to throw');
}

/** The call throws a `DateError` (a `RangeError`) with `code`. */
function expectRange(run: () => unknown, code: DateErrorCode): void {
  const error = thrown(run);
  expect(error).toBeInstanceOf(DateError);
  expect(error).toBeInstanceOf(RangeError);
  expect(error).toMatchObject({ code, name: 'DateError' });
  expect(error).toHaveProperty('message', expect.stringMatching(new RegExp(`^${code}: `)));
}

/** The call throws a `DateTypeError` (a `TypeError`) with `code`. */
function expectType(run: () => unknown, code: DateErrorCode): void {
  const error = thrown(run);
  expect(error).toBeInstanceOf(DateTypeError);
  expect(error).toBeInstanceOf(TypeError);
  expect(error).toMatchObject({ code, name: 'DateTypeError' });
}

const BUC = 'Europe/Bucharest';

describe('DATE_ERROR_CODES', () => {
  it('gives every code a distinct ARKI_DATE_E value', () => {
    const codes = Object.values(DATE_ERROR_CODES);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^ARKI_DATE_E\d{3}$/);
  });

  it('carries the remediation given at the throw', () => {
    const error = thrown(() => plainDate('2026-05-20T10:00:00Z'));
    expect(error).toHaveProperty('remediation', expect.stringContaining('YYYY-MM-DD'));
  });
});

describe('thrown codes', () => {
  it('mixedKinds', () => {
    // @ts-expect-error — mixing kinds is a type error too
    expectType(() => equals(plainDate('2026-05-20'), instant('2026-05-20T00:00Z')), DATE_ERROR_CODES.mixedKinds);
    // @ts-expect-error — mixing kinds is a type error too
    expectType(() => diff(plainDate('2026-05-20'), instant('2026-05-20T00:00Z'), 'hour'), DATE_ERROR_CODES.mixedKinds);
    expectRange(
      () => formatRange(plainDate('2026-05-20'), plainDateTime('2026-05-21T09:00')),
      DATE_ERROR_CODES.mixedKinds,
    );
  });

  it('missingTimeZone', () => {
    expectRange(() => zoned('2026-05-20T09:30'), DATE_ERROR_CODES.missingTimeZone);
    // @ts-expect-error — parts need a zone
    expectType(() => zoned({ year: 2026, month: 5, day: 20 }), DATE_ERROR_CODES.missingTimeZone);
    expectType(
      () => isSame(instant('2026-10-09T22:30:00Z'), instant('2026-10-10T01:30:00Z'), 'day'),
      DATE_ERROR_CODES.missingTimeZone,
    );
  });

  it('noTimeOfDay', () => {
    expectRange(() => format(plainDate('2026-05-20'), 'HH'), DATE_ERROR_CODES.noTimeOfDay);
  });

  it('noTimeZone', () => {
    expectRange(() => format(plainDate('2026-05-20'), 'd', { timeZone: 'UTC' }), DATE_ERROR_CODES.noTimeZone);
  });

  it('zoneMismatch', () => {
    const evening = zoned({ year: 2026, month: 5, day: 20, hour: 21 }, BUC);
    expectRange(() => format(evening, 'HH', { timeZone: 'UTC' }), DATE_ERROR_CODES.zoneMismatch);
  });

  it('reversedRange', () => {
    const early = plainDate('2026-01-01');
    const late = plainDate('2026-12-31');
    expectRange(() => clamp(early, late, early), DATE_ERROR_CODES.reversedRange);
    expectRange(() => interval(late, early), DATE_ERROR_CODES.reversedRange);
    expectRange(() => age(late, early), DATE_ERROR_CODES.reversedRange);
  });

  it('invalidDateObject', () => {
    expectRange(() => instant(new Date(Number.NaN)), DATE_ERROR_CODES.invalidDateObject);
    expectRange(() => format(new Date(Number.NaN), 'yyyy'), DATE_ERROR_CODES.invalidDateObject);
  });

  it('wrongTextShape', () => {
    expectRange(() => plainDate('2026-05-20T10:00:00Z'), DATE_ERROR_CODES.wrongTextShape);
    expectRange(() => plainDateTime('2026-05-20T10:30Z'), DATE_ERROR_CODES.wrongTextShape);
    expectRange(() => date('2026-01-31', { timeZone: BUC }), DATE_ERROR_CODES.wrongTextShape);
  });

  it('invalidNumber', () => {
    expectRange(() => fromMillis(1.5), DATE_ERROR_CODES.invalidNumber);
    expectRange(() => nthWeekdayOfMonth(2026, 13, 1, 1), DATE_ERROR_CODES.invalidNumber);
  });

  it('durationOverflow', () => {
    expectRange(() => multiplyDuration(duration('PT2H'), Number.MAX_SAFE_INTEGER), DATE_ERROR_CODES.durationOverflow);
  });

  it('noBusinessDays', () => {
    expectRange(() => businessCalendar({ weekend: [1, 2, 3, 4, 5, 6, 7] }), DATE_ERROR_CODES.noBusinessDays);
  });

  it('unsupportedToken', () => {
    expectRange(() => parseDate('Q1 2026', 'qqq yyyy'), DATE_ERROR_CODES.unsupportedToken);
    expectRange(() => format(plainDate('2026-05-20'), 'j'), DATE_ERROR_CODES.unsupportedToken);
  });

  it('invalidPattern', () => {
    expectRange(() => parseDate('03-05', 'MM-dd'), DATE_ERROR_CODES.invalidPattern);
  });

  it('needsRelativeTo', () => {
    expectRange(() => subDuration(duration('P1D'), duration('PT1H')), DATE_ERROR_CODES.needsRelativeTo);
    expectRange(() => toUnits(duration('P1M'), ['day']), DATE_ERROR_CODES.needsRelativeTo);
  });

  it('invalidUnits', () => {
    expectRange(() => toUnits(duration('PT1H'), []), DATE_ERROR_CODES.invalidUnits);
    expectRange(() => toUnits(duration('PT1H'), ['minute', 'hour']), DATE_ERROR_CODES.invalidUnits);
  });

  it('unsupportedIncrement', () => {
    expectRange(
      () => floor(zoned('2026-05-20T10:00[Europe/Bucharest]'), 'day', { increment: 2 }),
      DATE_ERROR_CODES.unsupportedIncrement,
    );
  });

  it('runtimeUnsupported', () => {
    const real = Reflect.get(Intl, 'RelativeTimeFormat');
    Reflect.set(Intl, 'RelativeTimeFormat', undefined);
    try {
      expectRange(
        () => relative(instant('2026-01-01T00:00:00Z'), instant('2026-01-03T00:00:00Z'), { locale: 'en-US' }),
        DATE_ERROR_CODES.runtimeUnsupported,
      );
    } finally {
      Reflect.set(Intl, 'RelativeTimeFormat', real);
    }
  });

  it('tooManyItems', () => {
    const month = interval(plainDate('2026-01-01'), plainDate('2026-02-01'));
    expectRange(() => [...each(month, { days: 1 }, { maxItems: 3 })], DATE_ERROR_CODES.tooManyItems);
  });

  it('noProgress', () => {
    const month = interval(plainDate('2026-01-01'), plainDate('2026-02-01'));
    expectRange(() => each(month, { days: 0 }), DATE_ERROR_CODES.noProgress);
  });

  it('notRepresentable', () => {
    expectRange(
      () => toPickerDate(plainDate('2011-12-30'), { basis: 'zone', timeZone: 'Pacific/Apia' }),
      DATE_ERROR_CODES.notRepresentable,
    );
  });

  it('invalidWireValue', () => {
    const serializer = new StandardRPCJsonSerializer({ customJsonSerializers: temporalJsonSerializers });
    expectType(() => serializer.deserialize({ at: 42 }, [[100, 'at']]), DATE_ERROR_CODES.invalidWireValue);
  });

  it('numberCoercion', () => {
    const value = date('2026-05-20T10:00:00Z', { timeZone: BUC });
    expectType(() => Number(value), DATE_ERROR_CODES.numberCoercion);
  });

  it('noSuchDay', () => {
    expectRange(() => nthWeekdayOfMonth(2026, 5, 5, 1), DATE_ERROR_CODES.noSuchDay);
  });

  it('nonIsoCalendar', () => {
    // Elul 5784 is month 13 of a Hebrew leap year.
    const elul = Temporal.PlainDate.from('2024-09-15').withCalendar('hebrew');
    expectRange(() => quarter(elul), DATE_ERROR_CODES.nonIsoCalendar);
  });

  it('internal', () => {
    expectRange(() => weekdayOfEpochDay(1.5), DATE_ERROR_CODES.internal);
  });
});
