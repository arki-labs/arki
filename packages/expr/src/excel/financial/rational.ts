/**
 * Rational implementations of the financial functions. A name left out is `not-in-domain` in Rational.
 *
 * Rational holds the functions with an exact answer for every input: SLN,
 * SYD, ISPMT, DOLLARDE, DOLLARFR and FVSCHEDULE. The time-value-of-money functions take
 * a power with any exponent, so they live in Decimal, which rounds. The exact
 * cores here are shared with Decimal (`./decimal.ts`).
 */
import type { Rational } from '@arki/math/rational';
import { invariant } from '@arki/failure';
import { DivisionByZeroError } from '@arki/math/errors';
import { isRational, ratio } from '@arki/math/rational';

import type { RationalTable } from '../tables.js';
import type { financialNames } from './names.js';
import { ExcelError } from '../errors.js';
import { arrayOf, onlyNumbers, valueOf } from '../math-trig/arrays.js';

/** Argument `index` of a call. The arity is checked at compile, so a missing one is a bug. */
export function argument<T>(args: readonly T[], index: number): T {
  const value = args[index];
  invariant(value !== undefined, `argument ${index + 1} is missing although the arity was checked`);
  return value;
}

/** The integer part, toward zero: `-1.5` → `-1`. */
export function truncate(value: Rational): Rational {
  return ratio(value.numerator / value.denominator);
}

export function straightLine(cost: Rational, salvage: Rational, life: Rational): Rational {
  if (life.isZero()) throw new DivisionByZeroError('SLN divides by life, which is 0');
  return cost.minus(salvage).dividedBy(life);
}

/** `(cost − salvage)·(life − per + 1)·2 / (life·(life + 1))`. */
export function sumOfYears(cost: Rational, salvage: Rational, life: Rational, per: Rational): Rational {
  if (!life.isPositive() || !per.isPositive() || per.gt(life)) {
    throw new ExcelError('#NUM!', 'SYD needs life > 0 and 0 < per <= life');
  }
  return cost
    .minus(salvage)
    .times(life.minus(per).plus(1))
    .times(2)
    .dividedBy(life.times(life.plus(1)));
}

/** `pv·rate·(per/nper − 1)`: interest of period `per`, counted from 0, when the principal falls evenly. */
export function evenPrincipalInterest(rate: Rational, per: Rational, nper: Rational, pv: Rational): Rational {
  if (nper.isZero()) throw new DivisionByZeroError('ISPMT divides by nper, which is 0');
  return pv.times(rate).times(per.dividedBy(nper).minus(1));
}

/** The truncated `fraction` of DOLLARDE and DOLLARFR: #NUM! below 0, #DIV/0! from 0 to 1. */
function priceFraction(name: string, fraction: Rational): bigint {
  const whole = fraction.numerator / fraction.denominator;
  if (whole < 0n) throw new ExcelError('#NUM!', `${name} needs fraction >= 0, got ${fraction.toString()}`);
  if (whole === 0n) {
    throw new DivisionByZeroError(`${name} divides by the fraction ${fraction.toString()}, which truncates to 0`);
  }
  return whole;
}

/** `10^ceil(log10(fraction))`: 16 → 100, 10 → 10, 1 → 1. */
function decimalPlaces(fraction: bigint): bigint {
  let power = 1n;
  while (power < fraction) power *= 10n;
  return power;
}

/** DOLLARDE: `1.02` with fraction 16 reads as 1 and 2/16, so 1.125. */
export function fractionalToDecimal(dollar: Rational, fraction: Rational): Rational {
  const denominator = priceFraction('DOLLARDE', fraction);
  const whole = truncate(dollar);
  return whole.plus(dollar.minus(whole).times(decimalPlaces(denominator)).dividedBy(denominator));
}

/** DOLLARFR: `1.125` with fraction 16 is 1 and 2/16, written 1.02. */
export function decimalToFractional(dollar: Rational, fraction: Rational): Rational {
  const denominator = priceFraction('DOLLARFR', fraction);
  const whole = truncate(dollar);
  return whole.plus(dollar.minus(whole).times(denominator).dividedBy(decimalPlaces(denominator)));
}

/** FVSCHEDULE: `principal·(1 + r₁)·(1 + r₂)·…`, exact. */
export function scheduleValue(principal: Rational, rates: readonly Rational[]): Rational {
  return rates.reduce((value, rate) => value.times(rate.plus(1)), principal);
}

export const financialRational: RationalTable<typeof financialNames> = {
  SLN: { variadic: args => straightLine(argument(args, 0), argument(args, 1), argument(args, 2)) },
  SYD: {
    variadic: args => sumOfYears(argument(args, 0), argument(args, 1), argument(args, 2), argument(args, 3)),
  },
  ISPMT: {
    variadic: args =>
      evenPrincipalInterest(argument(args, 0), argument(args, 1), argument(args, 2), argument(args, 3)),
  },
  DOLLARDE: { binary: fractionalToDecimal },
  DOLLARFR: { binary: decimalToFractional },
  FVSCHEDULE: {
    arrays: args =>
      scheduleValue(valueOf(args[0], isRational), onlyNumbers('FVSCHEDULE', arrayOf(args[1], isRational)).values),
  },
};
