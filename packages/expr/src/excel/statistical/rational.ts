/** Rational implementations of the statistical functions. A name left out is `not-in-domain` in Rational. */
import type { Rational } from '@arki/math/rational';
import { isRational, ratio } from '@arki/math/rational';

import type { ArrayArgument } from '../../arrays.js';
import type { RationalTable } from '../tables.js';
import {
  covariance,
  line,
  percentileExc,
  percentileInc,
  percentRank,
  prob,
  quartile,
  ranked,
  signedSquare,
  trimMean,
} from './array-exact.js';
import type { Data, IsValue } from './arrays.js';
import { arrayOf, scalarOf } from './arrays.js';
import {
  average,
  averageDeviation,
  extreme,
  harmonicMean,
  middle,
  permut,
  permutationsWithRepetition,
  squaredDeviations,
  standardize,
  variance,
} from './exact.js';
import { firstMode } from './mode.js';
import type { statisticalNames } from './names.js';

/** Excel truncates integer arguments toward zero. */
function truncated(value: Rational): bigint {
  return value.numerator / value.denominator;
}

type Arg = Rational | ArrayArgument<Rational>;

const isValue: IsValue<Rational> = (value): value is Rational => isRational(value);

function array(arg: Arg | undefined): Data<Rational> {
  return arrayOf(arg, isValue);
}

function values(arg: Arg | undefined): readonly Rational[] {
  return arrayOf(arg, isValue).values;
}

function scalar(arg: Arg | undefined): Rational {
  return scalarOf(arg, isValue);
}

/** PERCENTRANK's optional significance: 3 decimals by default. */
function significance(arg: Arg | undefined): Rational {
  return arg === undefined ? ratio(3) : scalar(arg);
}

/** FORECAST(x, known_y's, known_x's): the line's value at x. */
function forecast(name: string) {
  return {
    arrays: (args: readonly Arg[]) => {
      const { slope, intercept } = line(array(args[1]), array(args[2]), name);
      return intercept.plus(slope.times(scalar(args[0])));
    },
  };
}

const mean = { variadic: average } as const;
const largest = { variadic: (args: readonly Rational[]) => extreme(args, 1) } as const;
const smallest = { variadic: (args: readonly Rational[]) => extreme(args, -1) } as const;
const count = { variadic: (args: readonly Rational[]) => ratio(args.length) } as const;
const sampleVariance = { variadic: (args: readonly Rational[]) => variance(args, 1) } as const;
const populationVariance = { variadic: (args: readonly Rational[]) => variance(args, 0) } as const;

/**
 * Every statistic with an exact fraction for a value. The A variants equal the
 * plain ones for typed numbers. Roots (STDEV, GEOMEAN, CORREL, PEARSON,
 * STEYX), shape statistics, every distribution and the tests on them
 * (T.TEST, F.TEST, CHISQ.TEST, Z.TEST) are `not-in-domain`.
 */
export const statisticalRational: RationalTable<typeof statisticalNames> = {
  AVERAGE: mean,
  AVERAGEA: mean,
  MEDIAN: { variadic: middle },
  MAX: largest,
  MAXA: largest,
  MIN: smallest,
  MINA: smallest,
  'MODE.SNGL': { variadic: args => firstMode(args, value => value.toString()) },
  COUNT: count,
  COUNTA: count,
  'VAR.S': sampleVariance,
  'VAR.P': populationVariance,
  VARA: sampleVariance,
  VARPA: populationVariance,
  AVEDEV: { variadic: averageDeviation },
  DEVSQ: { variadic: squaredDeviations },
  HARMEAN: { variadic: harmonicMean },
  STANDARDIZE: { variadic: standardize },
  PERMUT: { binary: (n, k, env) => ratio(permut(truncated(n), truncated(k), env.digits)) },
  PERMUTATIONA: { binary: (n, k, env) => ratio(permutationsWithRepetition(truncated(n), truncated(k), env.digits)) },
  LARGE: { arrays: args => ranked(values(args[0]), scalar(args[1]), true, (a, b) => a.compareTo(b)) },
  SMALL: { arrays: args => ranked(values(args[0]), scalar(args[1]), false, (a, b) => a.compareTo(b)) },
  'PERCENTILE.INC': { arrays: args => percentileInc(values(args[0]), scalar(args[1])) },
  'PERCENTILE.EXC': { arrays: args => percentileExc(values(args[0]), scalar(args[1])) },
  'QUARTILE.INC': { arrays: args => quartile(values(args[0]), scalar(args[1]), true) },
  'QUARTILE.EXC': { arrays: args => quartile(values(args[0]), scalar(args[1]), false) },
  'PERCENTRANK.INC': {
    arrays: (args, env) =>
      percentRank(values(args[0]), scalar(args[1]), significance(args[2]), true, env.digits),
  },
  'PERCENTRANK.EXC': {
    arrays: (args, env) =>
      percentRank(values(args[0]), scalar(args[1]), significance(args[2]), false, env.digits),
  },
  TRIMMEAN: { arrays: args => trimMean(values(args[0]), scalar(args[1])) },
  PROB: {
    arrays: args => {
      const lower = scalar(args[2]);
      return prob(array(args[0]), array(args[1]), lower, args[3] === undefined ? lower : scalar(args[3]));
    },
  },
  RSQ: { arrays: args => signedSquare(array(args[0]), array(args[1]), 'RSQ').square },
  SLOPE: { arrays: args => line(array(args[0]), array(args[1]), 'SLOPE').slope },
  INTERCEPT: { arrays: args => line(array(args[0]), array(args[1]), 'INTERCEPT').intercept },
  'COVARIANCE.P': { arrays: args => covariance(array(args[0]), array(args[1]), 0) },
  'COVARIANCE.S': { arrays: args => covariance(array(args[0]), array(args[1]), 1) },
  FORECAST: forecast('FORECAST'),
  'FORECAST.LINEAR': forecast('FORECAST.LINEAR'),
};
