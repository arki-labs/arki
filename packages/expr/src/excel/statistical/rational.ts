/** Rational implementations of the statistical functions. A name left out is `not-in-domain` in Rational. */
import type { Rational } from '@arki/math/rational';
import { isRational, ratio } from '@arki/math/rational';

import type { ArrayArgument } from '../../arrays.js';
import type { Variadic } from '../../exact.js';
import type { ListName } from '../lists.js';
import { exactList } from '../lists.js';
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
import { numbersOf, pairsOf, scalarOf } from './arrays.js';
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

/** A list function: typed values and array constants as one list of fractions (`../lists.ts`). */
function list(name: ListName, builtin: { readonly variadic: Variadic<Rational, undefined> }) {
  return exactList(name, isValue, builtin);
}

/** A data array's numbers: TRUE and FALSE ignored, none left `#NUM!`. */
function values(arg: Arg | undefined, name: string): readonly Rational[] {
  return numbersOf(arg, isValue, name);
}

/** Two arrays' paired numbers, a pair with TRUE or FALSE dropped; `empty` when none is left. */
function pairs(args: readonly Arg[], at: number, name: string, empty?: '#N/A'): [Data<Rational>, Data<Rational>] {
  return pairsOf(args[at], args[at + 1], isValue, name, empty);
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
      const { slope, intercept } = line(...pairs(args, 1, name, '#N/A'), name);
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
 * plain ones for typed numbers; inside an array they count TRUE as 1 and FALSE
 * as 0. Roots (STDEV, GEOMEAN, CORREL, PEARSON,
 * STEYX), shape statistics, every distribution and the tests on them
 * (T.TEST, F.TEST, CHISQ.TEST, Z.TEST) are `not-in-domain`.
 */
export const statisticalRational: RationalTable<typeof statisticalNames> = {
  AVERAGE: list('AVERAGE', mean),
  AVERAGEA: list('AVERAGEA', mean),
  MEDIAN: list('MEDIAN', { variadic: middle }),
  MAX: list('MAX', largest),
  MAXA: list('MAXA', largest),
  MIN: list('MIN', smallest),
  MINA: list('MINA', smallest),
  'MODE.SNGL': list('MODE.SNGL', { variadic: args => firstMode(args, value => value.toString()) }),
  COUNT: list('COUNT', count),
  COUNTA: list('COUNTA', count),
  'VAR.S': list('VAR.S', sampleVariance),
  'VAR.P': list('VAR.P', populationVariance),
  VARA: list('VARA', sampleVariance),
  VARPA: list('VARPA', populationVariance),
  AVEDEV: list('AVEDEV', { variadic: averageDeviation }),
  DEVSQ: list('DEVSQ', { variadic: squaredDeviations }),
  HARMEAN: list('HARMEAN', { variadic: harmonicMean }),
  STANDARDIZE: { variadic: standardize },
  PERMUT: { binary: (n, k, env) => ratio(permut(truncated(n), truncated(k), env.digits)) },
  PERMUTATIONA: { binary: (n, k, env) => ratio(permutationsWithRepetition(truncated(n), truncated(k), env.digits)) },
  LARGE: { arrays: args => ranked(values(args[0], 'LARGE'), scalar(args[1]), true, (a, b) => a.compareTo(b)) },
  SMALL: { arrays: args => ranked(values(args[0], 'SMALL'), scalar(args[1]), false, (a, b) => a.compareTo(b)) },
  'PERCENTILE.INC': { arrays: args => percentileInc(values(args[0], 'PERCENTILE.INC'), scalar(args[1])) },
  'PERCENTILE.EXC': { arrays: args => percentileExc(values(args[0], 'PERCENTILE.EXC'), scalar(args[1])) },
  'QUARTILE.INC': { arrays: args => quartile(values(args[0], 'QUARTILE.INC'), scalar(args[1]), true) },
  'QUARTILE.EXC': { arrays: args => quartile(values(args[0], 'QUARTILE.EXC'), scalar(args[1]), false) },
  'PERCENTRANK.INC': {
    arrays: (args, env) =>
      percentRank(values(args[0], 'PERCENTRANK.INC'), scalar(args[1]), significance(args[2]), true, env.digits),
  },
  'PERCENTRANK.EXC': {
    arrays: (args, env) =>
      percentRank(values(args[0], 'PERCENTRANK.EXC'), scalar(args[1]), significance(args[2]), false, env.digits),
  },
  TRIMMEAN: { arrays: args => trimMean(values(args[0], 'TRIMMEAN'), scalar(args[1])) },
  PROB: {
    arrays: args => {
      const lower = scalar(args[2]);
      return prob(...pairs(args, 0, 'PROB'), lower, args[3] === undefined ? lower : scalar(args[3]));
    },
  },
  RSQ: { arrays: args => signedSquare(...pairs(args, 0, 'RSQ', '#N/A'), 'RSQ').square },
  SLOPE: { arrays: args => line(...pairs(args, 0, 'SLOPE', '#N/A'), 'SLOPE').slope },
  INTERCEPT: { arrays: args => line(...pairs(args, 0, 'INTERCEPT', '#N/A'), 'INTERCEPT').intercept },
  'COVARIANCE.P': { arrays: args => covariance(...pairs(args, 0, 'COVARIANCE.P'), 0) },
  'COVARIANCE.S': { arrays: args => covariance(...pairs(args, 0, 'COVARIANCE.S'), 1) },
  FORECAST: forecast('FORECAST'),
  'FORECAST.LINEAR': forecast('FORECAST.LINEAR'),
};
