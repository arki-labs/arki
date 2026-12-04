/**
 * Float implementations of the statistical functions. The type requires one for every name.
 *
 * Each function checks Excel's documented argument rules first and throws
 * `ExcelError` with Excel's value; integer arguments are truncated as Excel
 * truncates them. A result Excel cannot hold (an infinity) is `#NUM!`.
 * `@arki/math` takes its distribution parameters in its own order; each call
 * below names the mapping.
 */
import {
  betaDistribution,
  binomial,
  chiSquare,
  erf,
  exponential,
  fisherF,
  gamma,
  gammaDistribution,
  gammaLn,
  hypergeometric,
  lognormal,
  negativeBinomial,
  normal,
  poisson,
  standardNormal,
  studentT,
  weibull,
} from '@arki/math/distributions';
import type { ContinuousDistribution, DiscreteDistribution } from '@arki/math/distributions';
import {
  geometricMean,
  harmonicMean,
  kurtosis,
  mean,
  median,
  skewness,
  stddev,
  variance,
} from '@arki/math/stats';

import type { FloatTable } from '../tables.js';
import { ExcelError } from '../errors.js';
import { floatList } from '../lists.js';
import { arrayFloat } from './array-float.js';
import { firstMode } from './mode.js';
import type { statisticalNames } from './names.js';

/** Excel's `#NUM!`: an argument outside the range the function documents. */
function numError(message: string): ExcelError {
  return new ExcelError('#NUM!', message);
}

/** A result Excel can show: finite (else `#NUM!`), and never `-0`. */
function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw numError(`${name} has no finite value for these arguments`);
  return value === 0 ? 0 : value;
}

/** Excel's `cumulative` flag: any number but 0 is TRUE. */
function isCumulative(flag: number): boolean {
  return flag !== 0;
}

/** The density or the cumulative probability at `x`, as Excel's `cumulative` flag picks. */
function distAt(
  dist: ContinuousDistribution | DiscreteDistribution,
  x: number,
  cumulative: number,
  name: string,
): number {
  return finite(isCumulative(cumulative) ? dist.cdf(x) : 'pdf' in dist ? dist.pdf(x) : dist.pmf(x), name);
}

/** A probability for an inverse: `#NUM!` outside `(0, 1)`, or `[0, 1]`/`(0, 1]` where Excel allows the ends. */
function probability(p: number, name: string, ends: 'open' | 'closed' | 'open-closed'): number {
  const low = ends === 'closed' ? p >= 0 : p > 0;
  const high = ends === 'open' ? p < 1 : p <= 1;
  if (!(low && high)) {
    const range = ends === 'closed' ? '[0, 1]' : ends === 'open' ? '(0, 1)' : '(0, 1]';
    throw numError(`${name} needs a probability in ${range}, got ${p}`);
  }
  return p;
}

/** A parameter that must be greater than 0. */
function positive(value: number, what: string, name: string): number {
  if (!(value > 0)) throw numError(`${name} needs ${what} greater than 0, got ${value}`);
  return value;
}

/** Degrees of freedom: truncated, then at least 1 (and at most 10^10 for chi-square, as Excel documents). */
function degrees(value: number, name: string, max = Infinity): number {
  const df = Math.trunc(value);
  if (!(df >= 1 && df <= max)) throw numError(`${name} needs degrees of freedom from 1, got ${value}`);
  return df;
}

/** STDEV.S and SKEW report `#DIV/0!` when every value is the same (a zero standard deviation). */
function spread(values: readonly number[], name: string): readonly number[] {
  if (values.every(value => value === values[0])) {
    throw new ExcelError('#DIV/0!', `${name} needs values that are not all the same`);
  }
  return values;
}

function averageDeviation(values: readonly number[]): number {
  const center = mean(values);
  let sum = 0;
  for (const value of values) sum += Math.abs(value - center);
  return sum / values.length;
}

function squaredDeviations(values: readonly number[]): number {
  const center = mean(values);
  let sum = 0;
  for (const value of values) sum += (value - center) ** 2;
  return sum;
}

const average = (values: readonly number[]): number => mean(values);
/** Excel: MAX and MIN of no numbers (only TRUE or FALSE inside arrays) are 0. */
const largest = (values: readonly number[]): number =>
  values.reduce((best, value) => Math.max(best, value), values[0] ?? 0);
const smallest = (values: readonly number[]): number =>
  values.reduce((best, value) => Math.min(best, value), values[0] ?? 0);
const count = (values: readonly number[]): number => values.length;
const sampleVariance = (values: readonly number[]): number => variance(values, { ddof: 1 });
const populationVariance = (values: readonly number[]): number => variance(values, { ddof: 0 });
const sampleDeviation = (values: readonly number[]): number => stddev(values, { ddof: 1 });
const populationDeviation = (values: readonly number[]): number => stddev(values, { ddof: 0 });

function normalDist(x: number, center: number, deviation: number, cumulative: number): number {
  return distAt(normal(center, positive(deviation, 'standard_dev', 'NORM.DIST')), x, cumulative, 'NORM.DIST');
}

function normalInv(p: number, center: number, deviation: number): number {
  probability(p, 'NORM.INV', 'open');
  return finite(normal(center, positive(deviation, 'standard_dev', 'NORM.INV')).quantile(p), 'NORM.INV');
}

function standardize(x: number, center: number, deviation: number): number {
  return finite((x - center) / positive(deviation, 'standard_dev', 'STANDARDIZE'), 'STANDARDIZE');
}

/** The sample size of CONFIDENCE.NORM and CONFIDENCE.T: truncated, at least 1. */
function sampleSize(size: number, name: string): number {
  const n = Math.trunc(size);
  if (!(n >= 1)) throw numError(`${name} needs size of at least 1, got ${size}`);
  return n;
}

function confidenceNorm(alpha: number, deviation: number, size: number): number {
  probability(alpha, 'CONFIDENCE.NORM', 'open');
  positive(deviation, 'standard_dev', 'CONFIDENCE.NORM');
  const n = sampleSize(size, 'CONFIDENCE.NORM');
  // z of the upper α/2 tail, read from the lower tail where it is accurate.
  return finite((-standardNormal.quantile(alpha / 2) * deviation) / Math.sqrt(n), 'CONFIDENCE.NORM');
}

function confidenceT(alpha: number, deviation: number, size: number): number {
  probability(alpha, 'CONFIDENCE.T', 'open');
  positive(deviation, 'standard_dev', 'CONFIDENCE.T');
  const n = sampleSize(size, 'CONFIDENCE.T');
  if (n === 1) throw new ExcelError('#DIV/0!', 'CONFIDENCE.T needs a size of at least 2');
  return finite((-studentT(n - 1).quantile(alpha / 2) * deviation) / Math.sqrt(n), 'CONFIDENCE.T');
}

function tDist(x: number, df: number, cumulative: number): number {
  return distAt(studentT(degrees(df, 'T.DIST')), x, cumulative, 'T.DIST');
}

function tDistTwoTailed(x: number, df: number): number {
  if (!(x >= 0)) throw numError(`T.DIST.2T needs x >= 0, got ${x}`);
  return finite(2 * studentT(degrees(df, 'T.DIST.2T')).sf(x), 'T.DIST.2T');
}

function tInvTwoTailed(p: number, df: number): number {
  probability(p, 'T.INV.2T', 'open-closed');
  return finite(-studentT(degrees(df, 'T.INV.2T')).quantile(p / 2), 'T.INV.2T');
}

const CHISQ_MAX_DF = 1e10;

function chisqDist(x: number, df: number, cumulative: number): number {
  if (!(x >= 0)) throw numError(`CHISQ.DIST needs x >= 0, got ${x}`);
  return distAt(chiSquare(degrees(df, 'CHISQ.DIST', CHISQ_MAX_DF)), x, cumulative, 'CHISQ.DIST');
}

function chisqDistRight(x: number, df: number): number {
  if (!(x >= 0)) throw numError(`CHISQ.DIST.RT needs x >= 0, got ${x}`);
  return finite(chiSquare(degrees(df, 'CHISQ.DIST.RT', CHISQ_MAX_DF)).sf(x), 'CHISQ.DIST.RT');
}

function chisqInv(p: number, df: number): number {
  probability(p, 'CHISQ.INV', 'closed');
  return finite(chiSquare(degrees(df, 'CHISQ.INV', CHISQ_MAX_DF)).quantile(p), 'CHISQ.INV');
}

function chisqInvRight(p: number, df: number): number {
  probability(p, 'CHISQ.INV.RT', 'closed');
  // @arki/math has no inverse of the survival function; 1 − p loses relative accuracy below p ≈ 1e-8.
  return finite(chiSquare(degrees(df, 'CHISQ.INV.RT', CHISQ_MAX_DF)).quantile(1 - p), 'CHISQ.INV.RT');
}

function fDist(x: number, df1: number, df2: number, cumulative: number): number {
  if (!(x >= 0)) throw numError(`F.DIST needs x >= 0, got ${x}`);
  return distAt(fisherF(degrees(df1, 'F.DIST'), degrees(df2, 'F.DIST')), x, cumulative, 'F.DIST');
}

function fDistRight(x: number, df1: number, df2: number): number {
  if (!(x >= 0)) throw numError(`F.DIST.RT needs x >= 0, got ${x}`);
  return finite(fisherF(degrees(df1, 'F.DIST.RT'), degrees(df2, 'F.DIST.RT')).sf(x), 'F.DIST.RT');
}

function fInv(p: number, df1: number, df2: number): number {
  probability(p, 'F.INV', 'closed');
  return finite(fisherF(degrees(df1, 'F.INV'), degrees(df2, 'F.INV')).quantile(p), 'F.INV');
}

function fInvRight(p: number, df1: number, df2: number): number {
  probability(p, 'F.INV.RT', 'closed');
  // P(X > x) = p for X ~ F(d1, d2) is P(1/X < 1/x) = p for 1/X ~ F(d2, d1): the lower tail, accurate for small p.
  return finite(1 / fisherF(degrees(df2, 'F.INV.RT'), degrees(df1, 'F.INV.RT')).quantile(p), 'F.INV.RT');
}

function exponDist(x: number, lambda: number, cumulative: number): number {
  if (!(x >= 0)) throw numError(`EXPON.DIST needs x >= 0, got ${x}`);
  return distAt(exponential(positive(lambda, 'lambda', 'EXPON.DIST')), x, cumulative, 'EXPON.DIST');
}

/** Excel GAMMA.DIST(x, alpha, beta) is `gammaDistribution(shape alpha, scale beta)`. */
function gammaDist(x: number, alpha: number, beta: number, cumulative: number): number {
  if (!(x >= 0)) throw numError(`GAMMA.DIST needs x >= 0, got ${x}`);
  const dist = gammaDistribution(positive(alpha, 'alpha', 'GAMMA.DIST'), positive(beta, 'beta', 'GAMMA.DIST'));
  return distAt(dist, x, cumulative, 'GAMMA.DIST');
}

function gammaInv(p: number, alpha: number, beta: number): number {
  probability(p, 'GAMMA.INV', 'closed');
  const dist = gammaDistribution(positive(alpha, 'alpha', 'GAMMA.INV'), positive(beta, 'beta', 'GAMMA.INV'));
  return finite(dist.quantile(p), 'GAMMA.INV');
}

/** Excel BETA.DIST(x, alpha, beta, cumulative, A, B) is `betaDistribution(alpha, beta, A, B)` at x. */
function betaDist(x: number, alpha: number, beta: number, cumulative: number, low = 0, high = 1): number {
  positive(alpha, 'alpha', 'BETA.DIST');
  positive(beta, 'beta', 'BETA.DIST');
  if (!(low < high && x >= low && x <= high)) throw numError(`BETA.DIST needs A <= x <= B and A < B`);
  return distAt(betaDistribution(alpha, beta, low, high), x, cumulative, 'BETA.DIST');
}

function betaInv(p: number, alpha: number, beta: number, low = 0, high = 1): number {
  probability(p, 'BETA.INV', 'open-closed');
  positive(alpha, 'alpha', 'BETA.INV');
  positive(beta, 'beta', 'BETA.INV');
  if (!(low < high)) throw numError('BETA.INV needs A < B');
  return finite(betaDistribution(alpha, beta, low, high).quantile(p), 'BETA.INV');
}

/** Excel LOGNORM.DIST(x, mean, standard_dev): the mean and deviation of ln x, as `lognormal(mu, sigma)` takes them. */
function lognormDist(x: number, center: number, deviation: number, cumulative: number): number {
  if (!(x > 0)) throw numError(`LOGNORM.DIST needs x > 0, got ${x}`);
  const dist = lognormal(center, positive(deviation, 'standard_dev', 'LOGNORM.DIST'));
  return distAt(dist, x, cumulative, 'LOGNORM.DIST');
}

function lognormInv(p: number, center: number, deviation: number): number {
  probability(p, 'LOGNORM.INV', 'open');
  return finite(lognormal(center, positive(deviation, 'standard_dev', 'LOGNORM.INV')).quantile(p), 'LOGNORM.INV');
}

/** Excel WEIBULL.DIST(x, alpha, beta): alpha is the shape and beta the scale, as `weibull(shape, scale)` takes them. */
function weibullDist(x: number, alpha: number, beta: number, cumulative: number): number {
  if (!(x >= 0)) throw numError(`WEIBULL.DIST needs x >= 0, got ${x}`);
  const dist = weibull(positive(alpha, 'alpha', 'WEIBULL.DIST'), positive(beta, 'beta', 'WEIBULL.DIST'));
  return distAt(dist, x, cumulative, 'WEIBULL.DIST');
}

/** A success probability: `#NUM!` outside [0, 1]. */
function chance(p: number, name: string): number {
  if (!(p >= 0 && p <= 1)) throw numError(`${name} needs probability_s in [0, 1], got ${p}`);
  return p;
}

function binomDist(successes: number, trials: number, p: number, cumulative: number): number {
  const k = Math.trunc(successes);
  const n = Math.trunc(trials);
  if (!(k >= 0 && k <= n)) throw numError(`BINOM.DIST needs 0 <= number_s <= trials, got ${successes}`);
  return distAt(binomial(n, chance(p, 'BINOM.DIST')), k, cumulative, 'BINOM.DIST');
}

/** P(low <= X <= high) for X ~ Binomial(trials, p); high defaults to low. */
function binomDistRange(trials: number, p: number, from: number, to = from): number {
  const n = Math.trunc(trials);
  const low = Math.trunc(from);
  const high = Math.trunc(to);
  if (!(n >= 0)) throw numError(`BINOM.DIST.RANGE needs trials >= 0, got ${trials}`);
  if (!(low >= 0 && low <= n)) throw numError(`BINOM.DIST.RANGE needs 0 <= number_s <= trials, got ${from}`);
  if (!(high >= low && high <= n)) throw numError(`BINOM.DIST.RANGE needs number_s <= number_s2 <= trials, got ${to}`);
  const dist = binomial(n, chance(p, 'BINOM.DIST.RANGE'));
  if (low === high) return finite(dist.pmf(low), 'BINOM.DIST.RANGE');
  // Subtract the two tails on the side away from the mean, where they are small and keep their digits.
  const value =
    low > dist.mean ? dist.sf(low - 1) - dist.sf(high) : dist.cdf(high) - (low === 0 ? 0 : dist.cdf(low - 1));
  return finite(Math.max(0, value), 'BINOM.DIST.RANGE');
}

function binomInv(trials: number, p: number, alpha: number): number {
  const n = Math.trunc(trials);
  if (!(n >= 0)) throw numError(`BINOM.INV needs trials >= 0, got ${trials}`);
  probability(alpha, 'BINOM.INV', 'closed');
  return finite(binomial(n, chance(p, 'BINOM.INV')).quantile(alpha), 'BINOM.INV');
}

function poissonDist(x: number, lambda: number, cumulative: number): number {
  const k = Math.trunc(x);
  if (!(k >= 0)) throw numError(`POISSON.DIST needs x >= 0, got ${x}`);
  if (!(lambda >= 0)) throw numError(`POISSON.DIST needs mean >= 0, got ${lambda}`);
  // A mean of 0 puts every event count at 0; @arki/math's poisson needs a mean above 0.
  if (lambda === 0) return isCumulative(cumulative) || k === 0 ? 1 : 0;
  return distAt(poisson(lambda), k, cumulative, 'POISSON.DIST');
}

/**
 * Excel HYPGEOM.DIST(sample_s, number_sample, population_s, number_pop) is
 * `hypergeometric(number_pop, population_s, number_sample)` at sample_s.
 */
function hypgeomDist(
  sampleS: number,
  sample: number,
  populationS: number,
  population: number,
  cumulative: number,
): number {
  const k = Math.trunc(sampleS);
  const n = Math.trunc(sample);
  const marked = Math.trunc(populationS);
  const size = Math.trunc(population);
  if (!(size > 0)) throw numError(`HYPGEOM.DIST needs number_pop > 0, got ${population}`);
  if (!(n > 0 && n <= size)) throw numError(`HYPGEOM.DIST needs 0 < number_sample <= number_pop, got ${sample}`);
  if (!(marked > 0 && marked <= size)) {
    throw numError(`HYPGEOM.DIST needs 0 < population_s <= number_pop, got ${populationS}`);
  }
  if (!(k >= Math.max(0, n - size + marked) && k <= Math.min(n, marked))) {
    throw numError(
      `HYPGEOM.DIST needs sample_s from max(0, number_sample - number_pop + population_s) to min(number_sample, population_s), got ${sampleS}`,
    );
  }
  return distAt(hypergeometric(size, marked, n), k, cumulative, 'HYPGEOM.DIST');
}

/**
 * Excel NEGBINOM.DIST(number_f, number_s, probability_s) is
 * `negativeBinomial(number_s, probability_s)` at number_f.
 */
function negbinomDist(failures: number, successes: number, p: number, cumulative: number): number {
  const f = Math.trunc(failures);
  const s = Math.trunc(successes);
  chance(p, 'NEGBINOM.DIST');
  if (!(f >= 0)) throw numError(`NEGBINOM.DIST needs number_f >= 0, got ${failures}`);
  if (!(s >= 1)) throw numError(`NEGBINOM.DIST needs number_s >= 1, got ${successes}`);
  return distAt(negativeBinomial(s, p), f, cumulative, 'NEGBINOM.DIST');
}

function fisher(x: number): number {
  if (!(x > -1 && x < 1)) throw numError(`FISHER needs -1 < x < 1, got ${x}`);
  return finite(Math.atanh(x), 'FISHER');
}

/** n! / (n − k)! as a double, multiplied term by term; it stops at the first overflow (`#NUM!`). */
function permut(number: number, chosen: number): number {
  const n = Math.trunc(number);
  const k = Math.trunc(chosen);
  if (!(n > 0 && k >= 0 && k <= n)) throw numError('PERMUT needs number > 0 and 0 <= number_chosen <= number');
  let result = 1;
  for (let i = 0; i < k && Number.isFinite(result); i++) result *= n - i;
  return finite(result, 'PERMUT');
}

function permutationA(number: number, chosen: number): number {
  const n = Math.trunc(number);
  const k = Math.trunc(chosen);
  if (!(n >= 0 && k >= 0)) throw numError('PERMUTATIONA needs number >= 0 and number_chosen >= 0');
  return finite(n ** k, 'PERMUTATIONA');
}

export const statisticalFloat: FloatTable<typeof statisticalNames> = {
  AVERAGE: floatList('AVERAGE', average),
  // The A variants equal the plain ones on typed values; inside an array they count TRUE as 1
  // and FALSE as 0 (`../lists.ts`).
  AVERAGEA: floatList('AVERAGEA', average),
  MEDIAN: floatList('MEDIAN', values => median(values)),
  MAX: floatList('MAX', largest),
  MAXA: floatList('MAXA', largest),
  MIN: floatList('MIN', smallest),
  MINA: floatList('MINA', smallest),
  'MODE.SNGL': floatList('MODE.SNGL', values => firstMode(values, value => value)),
  COUNT: floatList('COUNT', count),
  COUNTA: floatList('COUNTA', count),
  'VAR.S': floatList('VAR.S', sampleVariance),
  'VAR.P': floatList('VAR.P', populationVariance),
  VARA: floatList('VARA', sampleVariance),
  VARPA: floatList('VARPA', populationVariance),
  'STDEV.S': floatList('STDEV.S', sampleDeviation),
  'STDEV.P': floatList('STDEV.P', populationDeviation),
  STDEVA: floatList('STDEVA', sampleDeviation),
  STDEVPA: floatList('STDEVPA', populationDeviation),
  AVEDEV: floatList('AVEDEV', averageDeviation),
  DEVSQ: floatList('DEVSQ', squaredDeviations),
  GEOMEAN: floatList('GEOMEAN', values => geometricMean(values)),
  HARMEAN: floatList('HARMEAN', values => harmonicMean(values)),
  SKEW: floatList('SKEW', values => skewness(spread(values, 'SKEW'), { ddof: 1 })),
  'SKEW.P': floatList('SKEW.P', values => skewness(spread(values, 'SKEW.P'), { ddof: 0 })),
  KURT: floatList('KURT', values => kurtosis(spread(values, 'KURT'), { ddof: 1 })),
  'NORM.DIST': normalDist,
  'NORM.INV': normalInv,
  'NORM.S.DIST': (z, cumulative) => distAt(standardNormal, z, cumulative, 'NORM.S.DIST'),
  'NORM.S.INV': p => finite(standardNormal.quantile(probability(p, 'NORM.S.INV', 'open')), 'NORM.S.INV'),
  STANDARDIZE: standardize,
  // Φ(z) − ½ = erf(z/√2)/2, without the cancellation of the subtraction near z = 0.
  GAUSS: z => finite(erf(z / Math.SQRT2) / 2, 'GAUSS'),
  PHI: x => finite(standardNormal.pdf(x), 'PHI'),
  'CONFIDENCE.NORM': confidenceNorm,
  'T.DIST': tDist,
  'T.DIST.RT': (x, df) => finite(studentT(degrees(df, 'T.DIST.RT')).sf(x), 'T.DIST.RT'),
  'T.DIST.2T': tDistTwoTailed,
  'T.INV': (p, df) => finite(studentT(degrees(df, 'T.INV')).quantile(probability(p, 'T.INV', 'open-closed')), 'T.INV'),
  'T.INV.2T': tInvTwoTailed,
  'CONFIDENCE.T': confidenceT,
  'CHISQ.DIST': chisqDist,
  'CHISQ.DIST.RT': chisqDistRight,
  'CHISQ.INV': chisqInv,
  'CHISQ.INV.RT': chisqInvRight,
  'F.DIST': fDist,
  'F.DIST.RT': fDistRight,
  'F.INV': fInv,
  'F.INV.RT': fInvRight,
  'EXPON.DIST': exponDist,
  'GAMMA.DIST': gammaDist,
  'GAMMA.INV': gammaInv,
  'BETA.DIST': betaDist,
  'BETA.INV': betaInv,
  'LOGNORM.DIST': lognormDist,
  'LOGNORM.INV': lognormInv,
  'WEIBULL.DIST': weibullDist,
  'BINOM.DIST': binomDist,
  'BINOM.DIST.RANGE': binomDistRange,
  'BINOM.INV': binomInv,
  'POISSON.DIST': poissonDist,
  'HYPGEOM.DIST': hypgeomDist,
  'NEGBINOM.DIST': negbinomDist,
  GAMMA: x => finite(gamma(x), 'GAMMA'),
  GAMMALN: x => finite(gammaLn(x), 'GAMMALN'),
  'GAMMALN.PRECISE': x => finite(gammaLn(x), 'GAMMALN.PRECISE'),
  FISHER: fisher,
  FISHERINV: y => finite(Math.tanh(y), 'FISHERINV'),
  PERMUT: permut,
  PERMUTATIONA: permutationA,
  ...arrayFloat,
};
