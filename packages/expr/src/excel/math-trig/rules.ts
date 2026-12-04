/**
 * Excel's rules for the math & trigonometry functions that every domain shares:
 * which way CEILING, FLOOR and MROUND round, and the integer work behind FACT,
 * COMBIN, MULTINOMIAL, GCD and LCM. A domain turns its values into these inputs
 * (signs, truncated bigints) and the results back into its own values, so a rule
 * is written once.
 */
import { combinations, gcd, lcm } from '@arki/math/integer';
import type { RoundingMode } from '@arki/math/rounding';

import { ExcelError } from '../errors.js';
import type { MathTrigName } from './names.js';

/**
 * How one significance function rounds, from the signs of the number and of the
 * significance (-1, 0 or 1) and whether a `mode` argument is non-zero: the
 * direction to round to a multiple of |significance|, or `'zero'` when the
 * result is 0. Throws `ExcelError` where Excel shows an error value.
 */
type MultipleRule = (number: number, significance: number, awayFromZero: boolean) => RoundingMode | 'zero';

function signsDiffer(name: string): ExcelError {
  return new ExcelError('#NUM!', `${name} needs the number and the significance to have the same sign`);
}

/** Rounds toward +∞ for any sign; the significance's sign is ignored. */
const towardPlusInfinity: MultipleRule = (_number, significance) => (significance === 0 ? 'zero' : 'ceiling');

/**
 * The rounding rule of each significance function.
 * https://support.microsoft.com/en-us/excel/functions/ceiling-function and the
 * pages of the other seven.
 */
export const MULTIPLE_RULES = {
  // Half away from zero; a multiple of the other sign has no value.
  MROUND: (number, multiple) => {
    if (number === 0 || multiple === 0) return 'zero';
    if (number !== multiple) throw signsDiffer('MROUND');
    return 'halfUp';
  },
  // Legacy: a positive number with a negative significance is #NUM!; both negative round away from zero.
  CEILING: (number, significance) => {
    if (number === 0 || significance === 0) return 'zero';
    if (number > 0 && significance < 0) throw signsDiffer('CEILING');
    return significance < 0 ? 'up' : 'ceiling';
  },
  // Legacy: a zero significance is #DIV/0!; both negative round toward zero.
  FLOOR: (number, significance) => {
    if (number === 0) return 'zero';
    if (significance === 0) throw new ExcelError('#DIV/0!', 'FLOOR needs a non-zero significance');
    if (number > 0 && significance < 0) throw signsDiffer('FLOOR');
    return significance < 0 ? 'down' : 'floor';
  },
  // A non-zero mode rounds a negative number away from zero.
  'CEILING.MATH': (number, significance, awayFromZero) => {
    if (significance === 0) return 'zero';
    return number < 0 && awayFromZero ? 'floor' : 'ceiling';
  },
  // A non-zero mode rounds a negative number toward zero.
  'FLOOR.MATH': (number, significance, awayFromZero) => {
    if (significance === 0) return 'zero';
    return number < 0 && awayFromZero ? 'ceiling' : 'floor';
  },
  'CEILING.PRECISE': towardPlusInfinity,
  'ISO.CEILING': towardPlusInfinity,
  'FLOOR.PRECISE': (_number, significance) => (significance === 0 ? 'zero' : 'floor'),
} as const satisfies Partial<Record<MathTrigName, MultipleRule>>;

/**
 * Throws when a result would have more digits than the domain allows: #NUM! in
 * float, the `digits` budget in the exact domains.
 */
export type DigitCheck = (digits: number) => void;

/** Integer arguments (FACT, COMBIN, GCD, …) must be at least 2^53 below; Excel's own limit. */
const INTEGER_LIMIT = 2n ** 53n;

function digitsOf(value: bigint): number {
  return (value < 0n ? -value : value).toString().length;
}

/** log10 of a positive bigint, close enough for a digit estimate. */
function log10Of(value: bigint): number {
  const approximate = Number(value);
  return Number.isFinite(approximate) ? Math.log10(approximate) : digitsOf(value) - 1;
}

/** A count argument (already truncated toward zero): negative is #NUM!. */
function count(name: string, value: bigint): bigint {
  if (value < 0n) throw new ExcelError('#NUM!', `${name} needs numbers >= 0, got ${value}`);
  return value;
}

/** `n · (n - step) · (n - 2·step) …` down to 2, checking the digits before each step. */
function descendingProduct(n: bigint, step: bigint, check: DigitCheck): bigint {
  let product = 1n;
  let log = 0;
  for (let factor = n; factor > 1n; factor -= step) {
    log += log10Of(factor);
    check(Math.floor(log) + 1);
    product *= factor;
  }
  return product;
}

/** FACT: n! of the truncated number. */
export function fact(n: bigint, check: DigitCheck): bigint {
  return descendingProduct(count('FACT', n), 1n, check);
}

/** FACTDOUBLE: n!! = n · (n-2) · (n-4) …; 0!! and 1!! are 1. */
export function factDouble(n: bigint, check: DigitCheck): bigint {
  return descendingProduct(count('FACTDOUBLE', n), 2n, check);
}

/** C(n, k); `name` is the Excel function the rule is checked for. */
function choose(name: string, n: bigint, k: bigint, check: DigitCheck): bigint {
  count(name, n);
  count(name, k);
  if (n < k) throw new ExcelError('#NUM!', `${name} needs number >= number_chosen, got ${n} < ${k}`);
  const smaller = k < n - k ? k : n - k;
  if (smaller === 0n) return 1n;
  // C(n, m) >= (n/m)^m: a lower bound on its digits, checked before the bigint work.
  const lower = Number(smaller) * (log10Of(n) - log10Of(smaller));
  check(Math.min(Number.MAX_SAFE_INTEGER, Math.floor(lower) + 1));
  const result = combinations(n, smaller);
  check(digitsOf(result));
  return result;
}

/** COMBIN: the ways to choose k of n, without repetition. */
export function combin(n: bigint, k: bigint, check: DigitCheck): bigint {
  return choose('COMBIN', n, k, check);
}

/** COMBINA: the ways to choose k of n, with repetition: C(n + k - 1, k). */
export function combina(n: bigint, k: bigint, check: DigitCheck): bigint {
  count('COMBINA', n);
  count('COMBINA', k);
  if (n < k) throw new ExcelError('#NUM!', `COMBINA needs number >= number_chosen, got ${n} < ${k}`);
  return k === 0n ? 1n : choose('COMBINA', n + k - 1n, k, check);
}

/** MULTINOMIAL: (a + b + …)! / (a! · b! · …), as a product of binomials. */
export function multinomial(values: readonly bigint[], check: DigitCheck): bigint {
  let total = 0n;
  let product = 1n;
  for (const value of values) {
    total += count('MULTINOMIAL', value);
    product *= choose('MULTINOMIAL', total, value, check);
    check(digitsOf(product));
  }
  return product;
}

/** A GCD or LCM argument: 0 to 2^53 - 1. */
function divisorArgument(name: string, value: bigint): bigint {
  count(name, value);
  if (value >= INTEGER_LIMIT) throw new ExcelError('#NUM!', `${name} needs numbers below 2^53, got ${value}`);
  return value;
}

/** GCD: the greatest common divisor; 0 when every value is 0. */
export function gcdOf(values: readonly bigint[]): bigint {
  let result = 0n;
  for (const value of values) result = gcd(result, divisorArgument('GCD', value));
  return result;
}

/** LCM: the least common multiple; 0 when any value is 0. */
export function lcmOf(values: readonly bigint[], check: DigitCheck): bigint {
  let result = 1n;
  for (const value of values) {
    result = lcm(result, divisorArgument('LCM', value));
    check(digitsOf(result));
  }
  return result;
}
