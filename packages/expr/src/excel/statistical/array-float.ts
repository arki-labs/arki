/**
 * Float implementations of the statistical functions that take array
 * constants. Excel computes these in IEEE double; so do they.
 *
 * Methods, from Microsoft's pages and checked against LibreOffice Calc's
 * interpreter (`sc/source/core/tool/interpr3.cxx`), which copies Excel:
 * - LARGE rounds k up and SMALL rounds it down (LARGE(a, k) is SMALL(a, n + 1 − k)).
 * - PERCENTILE.INC interpolates at k(n − 1), PERCENTILE.EXC at k(n + 1) − 1
 *   (zero-based), which must fall inside the data: `@arki/math`'s `quantile`
 *   with the `linear` (R-7) and `weibull` (R-6) methods.
 * - PERCENTRANK cuts its result to `significance` decimals (0.5555 shows 0.555).
 * - TRIMMEAN drops floor(n × percent) values, rounded down to even, half from each end.
 * - CORREL, PEARSON, RSQ, SLOPE, INTERCEPT, STEYX and FORECAST use the formulas
 *   the pages print, on sums centered at the means: r = Sxy / √(Sxx·Syy), so
 *   CORREL({1,2,3},{3,2,1}) is exactly -1.
 * - A count Excel reads from a product (`n × percent`) is read at 15 significant
 *   digits first, as Excel holds them: 0.29 × 100 is 29, not 28.999999999999996.
 */
import { invariant } from '@arki/failure';
import { chiSquare, fisherF, standardNormal, studentT } from '@arki/math/distributions';
import { mean, quantile, variance } from '@arki/math/stats';

import type { ArrayArgument, ArrayFunction } from '../../arrays.js';
import { ExcelError } from '../errors.js';
import type { Data } from './arrays.js';
import {
  allSame,
  arrayOf,
  chiSquareFreedom,
  chiSquarePairs,
  noSpread,
  numbersOf,
  outOfRange,
  outsideData,
  pairsOf,
  samePairs,
  scalarOf,
} from './arrays.js';

type Arg = number | ArrayArgument<number>;

const isNumber = (value: Arg): value is number => typeof value === 'number';

/** The numbers of a data array, TRUE and FALSE ignored; none left is `#NUM!` (`#N/A` for Z.TEST). */
function data(arg: Arg | undefined, name: string): readonly number[] {
  return numbersOf(arg, isNumber, name, name === 'Z.TEST' ? '#N/A' : '#NUM!');
}

/** Paired numbers of two arrays, a pair with TRUE or FALSE dropped; `empty` when none is left. */
function paired(args: readonly Arg[], at: number, name: string, empty?: '#N/A') {
  return pairsOf(args[at], args[at + 1], isNumber, name, empty);
}

function scalar(arg: Arg | undefined): number {
  return scalarOf(arg, isNumber);
}

/** A result Excel can show: finite (else `#NUM!`), and never `-0`. */
function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new ExcelError('#NUM!', `${name} has no finite value for these arguments`);
  return value === 0 ? 0 : value;
}

/** The value at 15 significant digits, as Excel holds it. */
function fifteen(value: number): number {
  return Number(value.toPrecision(15));
}

/** An ascending copy (Hermes has no `toSorted`). */
function ascending(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

const equal = (a: number, b: number): boolean => a === b;

/** The `rank`-th value (1-based) from the top (LARGE) or the bottom (SMALL) of the data. */
function ranked(values: readonly number[], rank: number, fromTop: boolean, k: number): number {
  const name = fromTop ? 'LARGE' : 'SMALL';
  const n = values.length;
  if (!(rank >= 1 && rank <= n)) throw outOfRange(name, `k from 1 to ${n}`, k);
  const value = ascending(values)[fromTop ? n - rank : rank - 1];
  invariant(value !== undefined, 'rank is inside the data');
  return value;
}

function percentileInc(values: readonly number[], k: number, name: string): number {
  if (!(k >= 0 && k <= 1)) throw outOfRange(name, 'k from 0 to 1', k);
  return finite(quantile(values, k, { method: 'linear' }), name);
}

function percentileExc(values: readonly number[], k: number, name: string): number {
  const n = values.length;
  if (!(k > 0 && k < 1)) throw outOfRange(name, 'k between 0 and 1', k);
  const position = k * (n + 1);
  if (position < 1 || position > n) throw outOfRange(name, `k from 1/${n + 1} to ${n}/${n + 1}`, k);
  return finite(quantile(values, k, { method: 'weibull' }), name);
}

/** Excel truncates `quart`; QUARTILE.INC takes 0 to 4, QUARTILE.EXC 1 to 3. */
function quartile(values: readonly number[], quart: number, inclusive: boolean): number {
  const name = inclusive ? 'QUARTILE.INC' : 'QUARTILE.EXC';
  const q = Math.trunc(quart);
  const [low, high] = inclusive ? [0, 4] : [1, 3];
  if (!(q >= low && q <= high)) throw outOfRange(name, `quart from ${low} to ${high}`, quart);
  return inclusive ? percentileInc(values, q / 4, name) : percentileExc(values, q / 4, name);
}

/**
 * PERCENTRANK: the rank of x among the values as a fraction, interpolated
 * between neighbours, cut to `significance` decimals (at most the 15 a double
 * holds). `.INC` counts from 0 (the minimum) to 1 (the maximum); `.EXC` from
 * 1/(n + 1) to n/(n + 1). A value that repeats ranks at its first place.
 */
function percentRank(values: readonly number[], x: number, significance: number, inclusive: boolean): number {
  const name = inclusive ? 'PERCENTRANK.INC' : 'PERCENTRANK.EXC';
  const places = Math.trunc(significance);
  if (!(places >= 1)) throw outOfRange(name, 'significance of at least 1', significance);
  const sorted = ascending(values);
  const n = sorted.length;
  const lowest = sorted[0];
  const highest = sorted[n - 1];
  invariant(lowest !== undefined && highest !== undefined, 'an array holds a value');
  if (!(x >= lowest && x <= highest)) throw outsideData(name, x);
  // How many values lie below x; x sits at that index, or between it and the one before.
  let below = 0;
  while ((sorted[below] ?? Infinity) < x) below++;
  const at = sorted[below];
  const before = sorted[below - 1];
  invariant(at !== undefined, 'x is at most the largest value');
  const position = at === x || before === undefined ? below : below - 1 + (x - before) / (at - before);
  let rank: number;
  if (inclusive) rank = n === 1 ? 1 : position / (n - 1);
  else rank = (position + 1) / (n + 1);
  const scale = 10 ** Math.min(places, 15);
  return Math.floor(fifteen(rank * scale)) / scale;
}

function trimMean(values: readonly number[], percent: number): number {
  if (!(percent >= 0 && percent <= 1)) throw outOfRange('TRIMMEAN', 'percent from 0 to 1', percent);
  const n = values.length;
  const excluded = Math.floor(fifteen(n * percent));
  const half = (excluded - (excluded % 2)) / 2;
  if (n - 2 * half === 0) throw outOfRange('TRIMMEAN', 'a percent that keeps at least one value', percent);
  return finite(mean(ascending(values).slice(half, n - half)), 'TRIMMEAN');
}

function prob(xs: Data<number>, ps: Data<number>, lower: number, upper: number): number {
  samePairs(xs, ps, 'PROB');
  let total = 0;
  let inside = 0;
  for (const [index, p] of ps.values.entries()) {
    if (!(p > 0 && p <= 1)) throw outOfRange('PROB', 'each probability above 0 and at most 1', p);
    total += p;
    const x = xs.values[index];
    if (x !== undefined && x >= lower && x <= upper) inside += p;
  }
  if (fifteen(total) !== 1) throw outOfRange('PROB', 'probabilities that sum to 1', total);
  return finite(inside, 'PROB');
}

/** Sums centered at the means of paired data: Σ(x − x̄)², Σ(y − ȳ)², Σ(x − x̄)(y − ȳ). */
function centered(xs: readonly number[], ys: readonly number[]) {
  const meanX = mean(xs);
  const meanY = mean(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [index, x] of xs.entries()) {
    const dx = x - meanX;
    const dy = (ys[index] ?? meanY) - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  return { meanX, meanY, sxx, syy, sxy };
}

/** Σ(x − x̄)(y − ȳ) / (n − ddof): COVARIANCE.P (`ddof` 0) and COVARIANCE.S (`ddof` 1). */
function covariance(first: Data<number>, second: Data<number>, ddof: 0 | 1): number {
  const name = ddof === 0 ? 'COVARIANCE.P' : 'COVARIANCE.S';
  samePairs(first, second, name);
  const n = first.values.length;
  if (n <= ddof) throw noSpread(name, ddof === 0 ? 'a pair of numbers' : 'at least 2 pairs');
  return finite(centered(first.values, second.values).sxy / (n - ddof), name);
}

/** Pearson's r of two arrays; `#DIV/0!` when either has no spread. */
function pearson(first: Data<number>, second: Data<number>, name: string): number {
  samePairs(first, second, name);
  if (allSame(first.values, equal) || allSame(second.values, equal)) {
    throw noSpread(name, 'arrays whose values are not all the same');
  }
  const { sxx, syy, sxy } = centered(first.values, second.values);
  // Rounding can carry |r| a hair past 1; r is a cosine, so it is held to [-1, 1].
  return finite(Math.min(1, Math.max(-1, sxy / Math.sqrt(sxx * syy))), name);
}

/** The least-squares line through (known_x, known_y); `#DIV/0!` when every x is the same. */
function line(knownY: Data<number>, knownX: Data<number>, name: string) {
  samePairs(knownY, knownX, name);
  if (allSame(knownX.values, equal)) throw noSpread(name, "known_x's whose values are not all the same");
  const sums = centered(knownX.values, knownY.values);
  const slope = finite(sums.sxy / sums.sxx, name);
  return { ...sums, slope, intercept: finite(sums.meanY - slope * sums.meanX, name) };
}

/** √((Σ(y − ȳ)² − (Σ(x − x̄)(y − ȳ))² / Σ(x − x̄)²) / (n − 2)). */
function steyx(knownY: Data<number>, knownX: Data<number>): number {
  samePairs(knownY, knownX, 'STEYX');
  const n = knownY.values.length;
  if (n < 3) throw noSpread('STEYX', 'at least 3 pairs');
  const { sxx, syy, sxy } = line(knownY, knownX, 'STEYX');
  // The residual sum is never negative; rounding can make the difference a hair below 0.
  return finite(Math.sqrt(Math.max(0, syy - (sxy * sxy) / sxx) / (n - 2)), 'STEYX');
}

/** The t statistic and degrees of freedom of T.TEST's `type`: 1 paired, 2 equal variance, 3 unequal (Welch). */
function tStatistic(first: readonly number[], second: readonly number[], type: number): [t: number, df: number] {
  if (type === 1) {
    const differences = first.map((x, index) => x - (second[index] ?? x));
    if (allSame(differences, equal)) throw noSpread('T.TEST', 'paired differences that are not all the same');
    const n = differences.length;
    return [Math.abs(mean(differences)) / Math.sqrt(variance(differences) / n), n - 1];
  }
  const [n1, n2] = [first.length, second.length];
  if (allSame(first, equal) && allSame(second, equal)) throw noSpread('T.TEST', 'samples that are not all the same');
  const gap = Math.abs(mean(first) - mean(second));
  const [s1, s2] = [variance(first), variance(second)];
  if (type === 2) {
    const df = n1 + n2 - 2;
    const pooled = ((n1 - 1) * s1 + (n2 - 1) * s2) / df;
    return [gap / Math.sqrt(pooled * (1 / n1 + 1 / n2)), df];
  }
  // Welch: each sample's own variance, and Satterthwaite's degrees of freedom (not an integer).
  const [e1, e2] = [s1 / n1, s2 / n2];
  const share = e1 / (e1 + e2);
  return [gap / Math.sqrt(e1 + e2), 1 / (share ** 2 / (n1 - 1) + (1 - share) ** 2 / (n2 - 1))];
}

/** The paired type drops a pair with TRUE or FALSE; the two-sample types drop each sample's own. */
function tTest(args: readonly Arg[], tailsArg: number, typeArg: number): number {
  const tails = Math.trunc(tailsArg);
  const type = Math.trunc(typeArg);
  if (tails !== 1 && tails !== 2) throw outOfRange('T.TEST', 'tails of 1 or 2', tailsArg);
  if (type !== 1 && type !== 2 && type !== 3) throw outOfRange('T.TEST', 'type of 1, 2 or 3', typeArg);
  const [first, second] =
    type === 1
      ? paired(args, 0, 'T.TEST').map(sample => sample.values)
      : [numbersOf(args[0], isNumber, 'T.TEST', '#DIV/0!'), numbersOf(args[1], isNumber, 'T.TEST', '#DIV/0!')];
  invariant(first !== undefined && second !== undefined, 'two samples');
  if (first.length < 2 || second.length < 2) throw noSpread('T.TEST', 'at least 2 values in each array');
  const [t, df] = tStatistic(first, second, type);
  return finite(tails * studentT(df).sf(t), 'T.TEST');
}

/** Two-tailed: twice the smaller tail of F = s1² / s2² with (n1 − 1, n2 − 1) degrees of freedom. */
function fTest(args: readonly Arg[]): number {
  const xs = numbersOf(args[0], isNumber, 'F.TEST', '#DIV/0!');
  const ys = numbersOf(args[1], isNumber, 'F.TEST', '#DIV/0!');
  if (xs.length < 2 || ys.length < 2) throw noSpread('F.TEST', 'at least 2 values in each array');
  if (allSame(xs, equal) || allSame(ys, equal)) throw noSpread('F.TEST', 'arrays whose values are not all the same');
  const f = variance(xs) / variance(ys);
  const dist = fisherF(xs.length - 1, ys.length - 1);
  return finite(2 * Math.min(dist.cdf(f), dist.sf(f)), 'F.TEST');
}

/** The chance of a χ² at least Σ(A − E)²/E under independence. */
function chiSquareTest(actual: ArrayArgument<number>, expected: ArrayArgument<number>): number {
  const df = chiSquareFreedom(actual, expected);
  let chi = 0;
  for (const [a, e] of chiSquarePairs(actual, expected)) {
    if (e === 0) throw new ExcelError('#DIV/0!', 'CHISQ.TEST needs expected values that are not 0');
    chi += (a - e) ** 2 / e;
  }
  if (!(chi >= 0)) throw outOfRange('CHISQ.TEST', 'expected values above 0', chi);
  return finite(chiSquare(df).sf(finite(chi, 'CHISQ.TEST')), 'CHISQ.TEST');
}

/** One-tailed: P(Z > (x̄ − μ0) / (σ / √n)); σ defaults to the sample standard deviation. */
function zTest(values: readonly number[], mu: number, sigma: number | undefined): number {
  let deviation: number;
  if (sigma === undefined) {
    if (values.length < 2 || allSame(values, equal)) throw noSpread('Z.TEST', 'values that are not all the same');
    deviation = Math.sqrt(variance(values));
  } else {
    if (!(sigma > 0)) throw outOfRange('Z.TEST', 'sigma greater than 0', sigma);
    deviation = sigma;
  }
  const z = (mean(values) - mu) / (deviation / Math.sqrt(values.length));
  return finite(standardNormal.sf(finite(z, 'Z.TEST')), 'Z.TEST');
}

/** The optional fourth argument of PROB and third of PERCENTRANK and Z.TEST. */
function optional(arg: Arg | undefined): number | undefined {
  return arg === undefined ? undefined : scalar(arg);
}

function forecast(args: readonly Arg[], name: string): number {
  const fit = line(...paired(args, 1, name, '#N/A'), name);
  return finite(fit.intercept + fit.slope * scalar(args[0]), name);
}

/** Each array function under its Excel name, as the float table lists it. */
export const arrayFloat = {
  LARGE: {
    arrays: (...args) => {
      const k = scalar(args[1]);
      return ranked(data(args[0], 'LARGE'), Math.ceil(fifteen(k)), true, k);
    },
  },
  SMALL: {
    arrays: (...args) => {
      const k = scalar(args[1]);
      return ranked(data(args[0], 'SMALL'), Math.floor(fifteen(k)), false, k);
    },
  },
  'PERCENTILE.INC': {
    arrays: (...args) => percentileInc(data(args[0], 'PERCENTILE.INC'), scalar(args[1]), 'PERCENTILE.INC'),
  },
  'PERCENTILE.EXC': {
    arrays: (...args) => percentileExc(data(args[0], 'PERCENTILE.EXC'), scalar(args[1]), 'PERCENTILE.EXC'),
  },
  'QUARTILE.INC': { arrays: (...args) => quartile(data(args[0], 'QUARTILE.INC'), scalar(args[1]), true) },
  'QUARTILE.EXC': { arrays: (...args) => quartile(data(args[0], 'QUARTILE.EXC'), scalar(args[1]), false) },
  'PERCENTRANK.INC': {
    arrays: (...args) => percentRank(data(args[0], 'PERCENTRANK.INC'), scalar(args[1]), optional(args[2]) ?? 3, true),
  },
  'PERCENTRANK.EXC': {
    arrays: (...args) => percentRank(data(args[0], 'PERCENTRANK.EXC'), scalar(args[1]), optional(args[2]) ?? 3, false),
  },
  TRIMMEAN: { arrays: (...args) => trimMean(data(args[0], 'TRIMMEAN'), scalar(args[1])) },
  PROB: {
    arrays: (...args) => {
      const lower = scalar(args[2]);
      return prob(...paired(args, 0, 'PROB'), lower, optional(args[3]) ?? lower);
    },
  },
  'Z.TEST': { arrays: (...args) => zTest(data(args[0], 'Z.TEST'), scalar(args[1]), optional(args[2])) },
  CORREL: { arrays: (...args) => pearson(...paired(args, 0, 'CORREL'), 'CORREL') },
  PEARSON: { arrays: (...args) => pearson(...paired(args, 0, 'PEARSON', '#N/A'), 'PEARSON') },
  RSQ: {
    arrays: (...args) => {
      const r = pearson(...paired(args, 0, 'RSQ', '#N/A'), 'RSQ');
      return r * r;
    },
  },
  SLOPE: { arrays: (...args) => line(...paired(args, 0, 'SLOPE', '#N/A'), 'SLOPE').slope },
  INTERCEPT: { arrays: (...args) => line(...paired(args, 0, 'INTERCEPT', '#N/A'), 'INTERCEPT').intercept },
  STEYX: { arrays: (...args) => steyx(...paired(args, 0, 'STEYX')) },
  'COVARIANCE.P': { arrays: (...args) => covariance(...paired(args, 0, 'COVARIANCE.P'), 0) },
  'COVARIANCE.S': { arrays: (...args) => covariance(...paired(args, 0, 'COVARIANCE.S'), 1) },
  FORECAST: { arrays: (...args) => forecast(args, 'FORECAST') },
  'FORECAST.LINEAR': { arrays: (...args) => forecast(args, 'FORECAST.LINEAR') },
  'T.TEST': { arrays: (...args) => tTest(args, scalar(args[2]), scalar(args[3])) },
  'F.TEST': { arrays: (...args) => fTest(args) },
  'CHISQ.TEST': { arrays: (...args) => chiSquareTest(arrayOf(args[0], isNumber), arrayOf(args[1], isNumber)) },
} satisfies Readonly<Record<string, ArrayFunction<number>>>;
