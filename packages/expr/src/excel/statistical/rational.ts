/** Rational implementations of the statistical functions. A name left out is `not-in-domain` in Rational. */
import type { Rational } from '@arki/math/rational';
import { ratio } from '@arki/math/rational';

import type { RationalTable } from '../tables.js';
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

const mean = { variadic: average } as const;
const largest = { variadic: (args: readonly Rational[]) => extreme(args, 1) } as const;
const smallest = { variadic: (args: readonly Rational[]) => extreme(args, -1) } as const;
const count = { variadic: (args: readonly Rational[]) => ratio(args.length) } as const;
const sampleVariance = { variadic: (args: readonly Rational[]) => variance(args, 1) } as const;
const populationVariance = { variadic: (args: readonly Rational[]) => variance(args, 0) } as const;

/**
 * Every statistic with an exact fraction for a value. The A variants equal the
 * plain ones for typed numbers. Roots (STDEV, GEOMEAN), shape statistics and
 * every distribution are `not-in-domain`.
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
};
