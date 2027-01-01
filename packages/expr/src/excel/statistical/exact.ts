/**
 * Exact statistics on fractions, shared by the Decimal and Rational tables.
 * Each is computed as one exact fraction; the Decimal table rounds it once,
 * at the end, with `decimalOf`.
 */
import { invariant } from '@arki/failure';
import type { Decimal } from '@arki/math/decimal';
import { gammaLn } from '@arki/math/distributions';
import { permutations } from '@arki/math/integer';
import type { Rational } from '@arki/math/rational';
import { ratio } from '@arki/math/rational';

import type { DecimalContext } from '../../decimal.js';
import { ExprLimitError } from '../../errors.js';
import type { Env } from '../../exact.js';
import { log10Abs, powerBudget } from '../../exact.js';
import { ExcelError } from '../errors.js';

/** The Decimal domain's step environment. */
export type DecimalEnv = Env<Required<DecimalContext>>;

/** Whether `1 / denominator` has a finite decimal form: its only prime factors are 2 and 5. */
function terminates(denominator: bigint): boolean {
  let rest = denominator < 0n ? -denominator : denominator;
  while (rest % 2n === 0n) rest /= 2n;
  while (rest % 5n === 0n) rest /= 5n;
  return rest === 1n;
}

/**
 * The fraction as a Decimal: exact when it terminates, else rounded at the
 * context's scale, which clears `env.exact` (with `rounding: 'unnecessary'`
 * math throws instead, as the domain's own division does).
 */
export function decimalOf(value: Rational, env: DecimalEnv): Decimal {
  if (terminates(value.denominator)) return value.toDecimal();
  env.exact = false;
  return value.toDecimal(env.settings);
}

export function total(values: readonly Rational[]): Rational {
  let sum = ratio(0);
  for (const value of values) sum = sum.plus(value);
  return sum;
}

export function average(values: readonly Rational[]): Rational {
  return total(values).dividedBy(values.length);
}

/** Σ(x − mean)²: Excel `DEVSQ`. */
export function squaredDeviations(values: readonly Rational[]): Rational {
  const mean = average(values);
  let sum = ratio(0);
  for (const value of values) {
    const deviation = value.minus(mean);
    sum = sum.plus(deviation.times(deviation));
  }
  return sum;
}

/** Sample (`ddof` 1) or population (`ddof` 0) variance. Excel: `#DIV/0!` for a sample of one value. */
export function variance(values: readonly Rational[], ddof: 0 | 1): Rational {
  if (values.length <= ddof) throw new ExcelError('#DIV/0!', 'a sample variance needs at least 2 values');
  return squaredDeviations(values).dividedBy(values.length - ddof);
}

/** Mean absolute deviation from the mean: Excel `AVEDEV`. */
export function averageDeviation(values: readonly Rational[]): Rational {
  const mean = average(values);
  let sum = ratio(0);
  for (const value of values) sum = sum.plus(value.minus(mean).abs());
  return sum.dividedBy(values.length);
}

/** n / Σ(1/x): Excel `HARMEAN`, `#NUM!` for a value that is not positive. */
export function harmonicMean(values: readonly Rational[]): Rational {
  let sum = ratio(0);
  for (const value of values) {
    if (!value.isPositive()) throw new ExcelError('#NUM!', 'HARMEAN needs values greater than 0');
    sum = sum.plus(value.inverse());
  }
  return ratio(values.length).dividedBy(sum);
}

/**
 * (x − mean) / standard deviation: Excel `STANDARDIZE(x, mean, standard_dev)`,
 * `#NUM!` when the deviation is not positive.
 */
export function standardize(args: readonly Rational[]): Rational {
  const [x, mean, deviation] = args;
  // The language checks the arity before the call; another count is a bug.
  invariant(
    x !== undefined && mean !== undefined && deviation !== undefined && args.length === 3,
    () => `STANDARDIZE takes 3 arguments, got ${args.length}`,
  );
  if (!deviation.isPositive()) throw new ExcelError('#NUM!', 'STANDARDIZE needs standard_dev greater than 0');
  return x.minus(mean).dividedBy(deviation);
}

/** The middle value, or the mean of the two middle values. */
export function middle(values: readonly Rational[]): Rational {
  const sorted = [...values].sort((a, b) => a.compareTo(b));
  const half = sorted.length >> 1;
  const upper = sorted[half];
  // The MEDIAN list rule turns an empty list into #NUM! before the call; an empty one here is a bug.
  invariant(upper !== undefined, 'MEDIAN takes at least 1 argument');
  const lower = sorted.length % 2 === 1 ? upper : sorted[half - 1];
  invariant(lower !== undefined, 'MEDIAN takes at least 1 argument');
  return lower.plus(upper).dividedBy(2);
}

/** The largest (`direction` 1) or smallest (`direction` -1) value; Excel's 0 when an array left no number. */
export function extreme(values: readonly Rational[], direction: 1 | -1): Rational {
  return values.reduce((best, value) => (value.compareTo(best) === direction ? value : best), values[0] ?? ratio(0));
}

/** n! / (n − k)!: Excel `PERMUT` on truncated integers; `#NUM!` for n ≤ 0, k < 0 or n < k. */
export function permut(n: bigint, k: bigint, digits: number): bigint {
  if (n <= 0n || k < 0n || n < k) {
    throw new ExcelError('#NUM!', 'PERMUT needs number > 0 and 0 <= number_chosen <= number');
  }
  // Digits of the result, ln(n!) − ln((n − k)!) over ln 10, checked before the bigint work.
  const size = k === 0n ? 1 : Math.floor((gammaLn(Number(n) + 1) - gammaLn(Number(n - k) + 1)) / Math.LN10) + 1;
  if (size > digits) throw new ExprLimitError('digits', digits, size);
  return permutations(n, k);
}

/** n^k: Excel `PERMUTATIONA` on truncated integers; `#NUM!` for a negative argument. */
export function permutationsWithRepetition(n: bigint, k: bigint, digits: number): bigint {
  if (n < 0n || k < 0n) throw new ExcelError('#NUM!', 'PERMUTATIONA needs number >= 0 and number_chosen >= 0');
  powerBudget(log10Abs(n), Number(k), digits);
  return n ** k;
}
