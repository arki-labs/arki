/**
 * The statistical array functions as exact fractions, shared by the Decimal
 * and Rational tables. The methods are the float ones (`array-float.ts`) with
 * no 15-digit reading: every count and interpolation is exact. Functions with
 * a root (CORREL, PEARSON, STEYX) give their exact square here; the Decimal
 * table rounds the root once, and Rational leaves them `not-in-domain`.
 */
import { invariant } from '@arki/failure';
import type { Rational } from '@arki/math/rational';
import { ratio } from '@arki/math/rational';

import { ExprLimitError } from '../../errors.js';
import type { Data } from './arrays.js';
import { allSame, noSpread, outOfRange, outsideData, samePairs } from './arrays.js';
import { average } from './exact.js';

type Values = readonly Rational[];

const equal = (a: Rational, b: Rational): boolean => a.eq(b);

/** The largest integer at most `value`. */
export function floorOf(value: Rational): bigint {
  const quotient = value.numerator / value.denominator;
  return value.numerator < 0n && quotient * value.denominator !== value.numerator ? quotient - 1n : quotient;
}

/** Toward zero, as Excel truncates an integer argument. */
export function truncatedOf(value: Rational): bigint {
  return value.numerator / value.denominator;
}

function ascending(values: Values): Rational[] {
  return [...values].sort((a, b) => a.compareTo(b));
}

function at(sorted: Values, index: bigint): Rational {
  const value = sorted[Number(index)];
  invariant(value !== undefined, 'the index is inside the data');
  return value;
}

/**
 * The `rank`-th value (1-based) from the top (LARGE: k rounded up) or the
 * bottom (SMALL: k rounded down), in any domain: `compare` orders the values,
 * so a Decimal keeps its own digits.
 */
export function ranked<T>(values: readonly T[], k: Rational, fromTop: boolean, compare: (a: T, b: T) => number): T {
  const rank = fromTop ? -floorOf(k.negated()) : floorOf(k);
  const n = BigInt(values.length);
  if (rank < 1n || rank > n) throw outOfRange(fromTop ? 'LARGE' : 'SMALL', `k from 1 to ${n}`, k.toString());
  const value = [...values].sort(compare)[Number(fromTop ? n - rank : rank - 1n)];
  invariant(value !== undefined, 'rank is inside the data');
  return value;
}

/** Linear interpolation at the zero-based `position` of the sorted data. */
function interpolated(sorted: Values, position: Rational): Rational {
  const lower = floorOf(position);
  const fraction = position.minus(ratio(lower));
  const low = at(sorted, lower);
  return fraction.isZero() ? low : low.plus(fraction.times(at(sorted, lower + 1n).minus(low)));
}

export function percentileInc(values: Values, k: Rational, name = 'PERCENTILE.INC'): Rational {
  if (k.isNegative() || k.gt(1)) throw outOfRange(name, 'k from 0 to 1', k.toString());
  return interpolated(ascending(values), k.times(values.length - 1));
}

export function percentileExc(values: Values, k: Rational, name = 'PERCENTILE.EXC'): Rational {
  const n = values.length;
  if (!k.isPositive() || k.gte(1)) throw outOfRange(name, 'k between 0 and 1', k.toString());
  const position = k.times(n + 1);
  if (position.lt(1) || position.gt(n)) throw outOfRange(name, `k from 1/${n + 1} to ${n}/${n + 1}`, k.toString());
  return interpolated(ascending(values), position.minus(1));
}

export function quartile(values: Values, quart: Rational, inclusive: boolean): Rational {
  const name = inclusive ? 'QUARTILE.INC' : 'QUARTILE.EXC';
  const q = truncatedOf(quart);
  const [low, high] = inclusive ? [0n, 4n] : [1n, 3n];
  if (q < low || q > high) throw outOfRange(name, `quart from ${low} to ${high}`, quart.toString());
  const k = ratio(q, 4n);
  return inclusive ? percentileInc(values, k, name) : percentileExc(values, k, name);
}

/** PERCENTRANK, cut to `significance` decimals; more decimals than the `digits` budget is a limit error. */
export function percentRank(
  values: Values,
  x: Rational,
  significance: Rational,
  inclusive: boolean,
  digits: number,
): Rational {
  const name = inclusive ? 'PERCENTRANK.INC' : 'PERCENTRANK.EXC';
  const places = truncatedOf(significance);
  if (places < 1n) throw outOfRange(name, 'significance of at least 1', significance.toString());
  if (places > BigInt(digits)) throw new ExprLimitError('digits', digits, Number(places));
  const sorted = ascending(values);
  const n = sorted.length;
  if (x.lt(at(sorted, 0n)) || x.gt(at(sorted, BigInt(n - 1)))) throw outsideData(name, x.toString());
  let below = 0;
  while (at(sorted, BigInt(below)).lt(x)) below++;
  const here = at(sorted, BigInt(below));
  let position = ratio(below);
  if (!here.eq(x)) {
    const before = at(sorted, BigInt(below - 1));
    position = ratio(below - 1).plus(x.minus(before).dividedBy(here.minus(before)));
  }
  let rank: Rational;
  if (inclusive) rank = n === 1 ? ratio(1) : position.dividedBy(n - 1);
  else rank = position.plus(1).dividedBy(n + 1);
  const scale = 10n ** places;
  return ratio(floorOf(rank.times(scale)), scale);
}

export function trimMean(values: Values, percent: Rational): Rational {
  if (percent.isNegative() || percent.gt(1)) throw outOfRange('TRIMMEAN', 'percent from 0 to 1', percent.toString());
  const n = values.length;
  const excluded = Number(floorOf(percent.times(n)));
  const half = (excluded - (excluded % 2)) / 2;
  if (n - 2 * half === 0) {
    throw outOfRange('TRIMMEAN', 'a percent that keeps at least one value', percent.toString());
  }
  return average(ascending(values).slice(half, n - half));
}

export function prob(
  xs: Data<Rational>,
  ps: Data<Rational>,
  lower: Rational,
  upper: Rational,
): Rational {
  samePairs(xs, ps, 'PROB');
  let sum = ratio(0);
  let inside = ratio(0);
  for (const [index, p] of ps.values.entries()) {
    if (!p.isPositive() || p.gt(1)) throw outOfRange('PROB', 'each probability above 0 and at most 1', p.toString());
    sum = sum.plus(p);
    const x = xs.values[index];
    if (x !== undefined && x.gte(lower) && x.lte(upper)) inside = inside.plus(p);
  }
  if (!sum.eq(1)) throw outOfRange('PROB', 'probabilities that sum to 1', sum.toString());
  return inside;
}

/** Centered sums of paired data: Σ(x − x̄)², Σ(y − ȳ)², Σ(x − x̄)(y − ȳ) and the means. */
function centered(xs: Values, ys: Values) {
  const meanX = average(xs);
  const meanY = average(ys);
  let sxx = ratio(0);
  let syy = ratio(0);
  let sxy = ratio(0);
  for (const [index, x] of xs.entries()) {
    const dx = x.minus(meanX);
    const dy = (ys[index] ?? meanY).minus(meanY);
    sxx = sxx.plus(dx.times(dx));
    syy = syy.plus(dy.times(dy));
    sxy = sxy.plus(dx.times(dy));
  }
  return { meanX, meanY, sxx, syy, sxy };
}

export function covariance(first: Data<Rational>, second: Data<Rational>, ddof: 0 | 1): Rational {
  const name = ddof === 0 ? 'COVARIANCE.P' : 'COVARIANCE.S';
  samePairs(first, second, name);
  const n = first.values.length;
  if (n <= ddof) throw noSpread(name, ddof === 0 ? 'a pair of numbers' : 'at least 2 pairs');
  return centered(first.values, second.values).sxy.dividedBy(n - ddof);
}

/** r² with the sign of r: what CORREL, PEARSON and RSQ share. `#DIV/0!` when either array has no spread. */
export function signedSquare(
  first: Data<Rational>,
  second: Data<Rational>,
  name: string,
): { square: Rational; negative: boolean } {
  samePairs(first, second, name);
  if (allSame(first.values, equal) || allSame(second.values, equal)) {
    throw noSpread(name, 'arrays whose values are not all the same');
  }
  const { sxx, syy, sxy } = centered(first.values, second.values);
  return { square: sxy.times(sxy).dividedBy(sxx.times(syy)), negative: sxy.isNegative() };
}

/** The least-squares slope and intercept through (known_x, known_y). */
export function line(knownY: Data<Rational>, knownX: Data<Rational>, name: string) {
  samePairs(knownY, knownX, name);
  if (allSame(knownX.values, equal)) throw noSpread(name, "known_x's whose values are not all the same");
  const { meanX, meanY, sxx, sxy } = centered(knownX.values, knownY.values);
  const slope = sxy.dividedBy(sxx);
  return { slope, intercept: meanY.minus(slope.times(meanX)) };
}

/** STEYX²: (Σ(y − ȳ)² − (Σ(x − x̄)(y − ȳ))² / Σ(x − x̄)²) / (n − 2). */
export function steyxSquare(knownY: Data<Rational>, knownX: Data<Rational>): Rational {
  samePairs(knownY, knownX, 'STEYX');
  const n = knownY.values.length;
  if (n < 3) throw noSpread('STEYX', 'at least 3 pairs');
  line(knownY, knownX, 'STEYX');
  const { sxx, syy, sxy } = centered(knownX.values, knownY.values);
  return syy.minus(sxy.times(sxy).dividedBy(sxx)).dividedBy(n - 2);
}
