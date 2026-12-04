/** Decimal implementations of the statistical functions. A name left out is `not-in-domain` in Decimal. */
import type { Decimal } from '@arki/math/decimal';
import { decimal } from '@arki/math/decimal';
import { nthRoot } from '@arki/math/decimal-math';
import type { Rational } from '@arki/math/rational';
import { median, stddev } from '@arki/math/stats';

import { ExprLimitError } from '../../errors.js';
import { log10Abs, powersEqual } from '../../exact.js';
import { ExcelError } from '../errors.js';
import type { DecimalTable } from '../tables.js';
import type { DecimalEnv } from './exact.js';
import {
  average,
  averageDeviation,
  decimalOf,
  harmonicMean,
  permut,
  permutationsWithRepetition,
  squaredDeviations,
  standardize,
  variance,
} from './exact.js';
import { firstMode } from './mode.js';
import type { statisticalNames } from './names.js';

/** Excel truncates integer arguments toward zero. */
function truncated(value: Decimal): bigint {
  return value.toScale(0, 'down').toBigInt();
}

function fractions(values: readonly Decimal[]): Rational[] {
  return values.map(value => value.toRational());
}

/** A statistic computed as one exact fraction, then rounded once at the context's scale. */
function exactly(statistic: (values: readonly Rational[]) => Rational) {
  return { variadic: (args: readonly Decimal[], env: DecimalEnv) => decimalOf(statistic(fractions(args)), env) };
}

/** The value with the largest (`direction` 1) or smallest (`direction` -1) fraction. */
function extremeOf(direction: 1 | -1) {
  return {
    variadic: (args: readonly Decimal[]) =>
      args.reduce((best, value) => (value.compareTo(best) === direction ? value : best)),
  };
}

/** The standard deviation, rounded once from the exact variance; exact only when its square is the variance. */
function deviation(ddof: 0 | 1) {
  return {
    variadic: (args: readonly Decimal[], env: DecimalEnv) => {
      const exactVariance = variance(fractions(args), ddof);
      const result = stddev(args, { ddof, scale: env.settings.scale, rounding: env.settings.rounding });
      if (env.exact && !powersEqual(result.toRational(), 2n, exactVariance, 1n)) env.exact = false;
      return result;
    },
  };
}

/** The n-th root of the product of n positive values: Excel `GEOMEAN`, rounded once at the context's scale. */
function geometricMean(args: readonly Decimal[], env: DecimalEnv): Decimal {
  let product = decimal(1);
  for (const value of args) {
    if (!value.isPositive()) throw new ExcelError('#NUM!', 'GEOMEAN needs values greater than 0');
    product = product.times(value);
    const digits = Math.max(log10Abs(product.coefficient), product.scale);
    if (digits > env.digits) throw new ExprLimitError('digits', env.digits, digits);
  }
  const result = nthRoot(product, args.length, env.settings);
  if (env.exact && !powersEqual(result.toRational(), BigInt(args.length), product.toRational(), 1n)) env.exact = false;
  return result;
}

const mean = exactly(average);
const largest = extremeOf(1);
const smallest = extremeOf(-1);
const count = { variadic: (args: readonly Decimal[]) => decimal(args.length) };
const sampleVariance = exactly(values => variance(values, 1));
const populationVariance = exactly(values => variance(values, 0));
const sampleDeviation = deviation(1);
const populationDeviation = deviation(0);

/**
 * Exact statistics, and those with a context-rounded meaning (a mean, a
 * variance, a root). The A variants equal the plain ones for typed numbers.
 * Shape statistics and every distribution are `not-in-domain`.
 */
export const statisticalDecimal: DecimalTable<typeof statisticalNames> = {
  AVERAGE: mean,
  AVERAGEA: mean,
  // The midpoint of two decimals always terminates, so the median is exact.
  MEDIAN: { variadic: args => median(args) },
  MAX: largest,
  MAXA: largest,
  MIN: smallest,
  MINA: smallest,
  'MODE.SNGL': { variadic: args => firstMode(args, value => value.toRational().toString()) },
  COUNT: count,
  COUNTA: count,
  'VAR.S': sampleVariance,
  'VAR.P': populationVariance,
  VARA: sampleVariance,
  VARPA: populationVariance,
  'STDEV.S': sampleDeviation,
  'STDEV.P': populationDeviation,
  STDEVA: sampleDeviation,
  STDEVPA: populationDeviation,
  AVEDEV: exactly(averageDeviation),
  DEVSQ: exactly(squaredDeviations),
  GEOMEAN: { variadic: geometricMean },
  HARMEAN: exactly(harmonicMean),
  STANDARDIZE: exactly(standardize),
  PERMUT: { binary: (n, k, env) => decimal(permut(truncated(n), truncated(k), env.digits)) },
  PERMUTATIONA: { binary: (n, k, env) => decimal(permutationsWithRepetition(truncated(n), truncated(k), env.digits)) },
};
