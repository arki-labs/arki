/** Decimal implementations of the statistical functions. A name left out is `not-in-domain` in Decimal. */
import type { Decimal } from '@arki/math/decimal';
import { decimal, isDecimal } from '@arki/math/decimal';
import { nthRoot, sqrt } from '@arki/math/decimal-math';
import type { Rational } from '@arki/math/rational';
import { ratio } from '@arki/math/rational';
import { median, stddev } from '@arki/math/stats';

import type { ArrayArgument } from '../../arrays.js';
import type { DecimalContext } from '../../decimal.js';
import { ExprLimitError } from '../../errors.js';
import type { Variadic } from '../../exact.js';
import { log10Abs, powersEqual } from '../../exact.js';
import { ExcelError } from '../errors.js';
import type { ListName } from '../lists.js';
import { exactList } from '../lists.js';
import type { DecimalTable } from '../tables.js';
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
  steyxSquare,
  trimMean,
} from './array-exact.js';
import type { Data, IsValue } from './arrays.js';
import { numbersOf, pairsOf, scalarOf } from './arrays.js';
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

/** The value with the largest (`direction` 1) or smallest (`direction` -1) fraction; Excel's 0 for no value. */
function extremeOf(direction: 1 | -1) {
  return {
    variadic: (args: readonly Decimal[]) =>
      args.reduce((best, value) => (value.compareTo(best) === direction ? value : best), args[0] ?? decimal(0)),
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

type Arg = Decimal | ArrayArgument<Decimal>;

const isValue: IsValue<Decimal> = (value): value is Decimal => isDecimal(value);

/** A list function: typed values and array constants as one list of decimals (`../lists.ts`). */
function list(name: ListName, builtin: { readonly variadic: Variadic<Decimal, Required<DecimalContext>> }) {
  return exactList(name, isValue, builtin);
}

/** A data array's numbers as exact fractions: TRUE and FALSE ignored, none left `#NUM!`. */
function numbers(arg: Arg | undefined, name: string): Rational[] {
  return fractions(numbersOf(arg, isValue, name));
}

/** Two arrays' paired numbers as fractions, a pair with TRUE or FALSE dropped; `empty` when none is left. */
function pairs(args: readonly Arg[], at: number, name: string, empty?: '#N/A'): [Data<Rational>, Data<Rational>] {
  const [first, second] = pairsOf(args[at], args[at + 1], isValue, name, empty);
  return [
    { rows: first.rows, columns: first.columns, values: fractions(first.values) },
    { rows: second.rows, columns: second.columns, values: fractions(second.values) },
  ];
}

function fraction(arg: Arg | undefined): Rational {
  return scalarOf(arg, isValue).toRational();
}

/** An array statistic computed as one exact fraction, then rounded once at the context's scale. */
function exactArrays(statistic: (args: readonly Arg[], env: DecimalEnv) => Rational) {
  return { arrays: (args: readonly Arg[], env: DecimalEnv) => decimalOf(statistic(args, env), env) };
}

/**
 * √square with the sign `negative` picks, rounded once at the context's scale.
 * The root is first cut (not rounded) one digit past the scale, read from the
 * square cut at twice as many digits: the square of every root with that many
 * digits has at most twice as many, so the cut moves no square across one. A
 * last "sticky" digit then stands for any remainder, so every rounding mode,
 * signed ones included, rounds as it would the exact root.
 */
function signedRoot(square: Rational, negative: boolean, env: DecimalEnv): Decimal {
  const { scale, rounding } = env.settings;
  const digits = 10n ** BigInt(2 * (scale + 1));
  const cut = ratio((square.numerator * digits) / square.denominator, digits);
  const root = sqrt(cut.toDecimal(), { scale: scale + 1, rounding: 'down' });
  const sticky = root.toRational().pow(2).eq(square) ? 0n : 1n;
  const longer = ratio(root.coefficient * 10n + sticky, 10n ** BigInt(scale + 2)).toDecimal();
  const result = (negative ? longer.negated() : longer).toScale(scale, rounding);
  if (env.exact && !result.toRational().pow(2).eq(square)) env.exact = false;
  return result;
}

/** CORREL and PEARSON: r = ±√r², rounded once. */
function correlation(name: string) {
  return {
    arrays: (args: readonly Arg[], env: DecimalEnv) => {
      const { square, negative } = signedSquare(...pairs(args, 0, name, name === 'PEARSON' ? '#N/A' : undefined), name);
      return signedRoot(square, negative, env);
    },
  };
}

/** FORECAST(x, known_y's, known_x's): the line's value at x. */
function forecast(name: string) {
  return exactArrays(args => {
    const { slope, intercept } = line(...pairs(args, 1, name, '#N/A'), name);
    return intercept.plus(slope.times(fraction(args[0])));
  });
}

/** PERCENTRANK's optional significance: 3 decimals by default. */
function significance(arg: Arg | undefined): Rational {
  return arg === undefined ? ratio(3) : fraction(arg);
}

/** LARGE and SMALL return a value of the data itself, its digits kept. */
function rankedValue(fromTop: boolean) {
  const name = fromTop ? 'LARGE' : 'SMALL';
  return {
    arrays: (args: readonly Arg[]) =>
      ranked(numbersOf(args[0], isValue, name), fraction(args[1]), fromTop, (a, b) => a.compareTo(b)),
  };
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
 * variance, a root). The A variants equal the plain ones for typed numbers;
 * inside an array they count TRUE as 1 and FALSE as 0.
 * Shape statistics, every distribution and the tests on them (T.TEST, F.TEST,
 * CHISQ.TEST, Z.TEST) are `not-in-domain`.
 */
export const statisticalDecimal: DecimalTable<typeof statisticalNames> = {
  AVERAGE: list('AVERAGE', mean),
  AVERAGEA: list('AVERAGEA', mean),
  // The midpoint of two decimals always terminates, so the median is exact.
  MEDIAN: list('MEDIAN', { variadic: args => median(args) }),
  MAX: list('MAX', largest),
  MAXA: list('MAXA', largest),
  MIN: list('MIN', smallest),
  MINA: list('MINA', smallest),
  'MODE.SNGL': list('MODE.SNGL', { variadic: args => firstMode(args, value => value.toRational().toString()) }),
  COUNT: list('COUNT', count),
  COUNTA: list('COUNTA', count),
  'VAR.S': list('VAR.S', sampleVariance),
  'VAR.P': list('VAR.P', populationVariance),
  VARA: list('VARA', sampleVariance),
  VARPA: list('VARPA', populationVariance),
  'STDEV.S': list('STDEV.S', sampleDeviation),
  'STDEV.P': list('STDEV.P', populationDeviation),
  STDEVA: list('STDEVA', sampleDeviation),
  STDEVPA: list('STDEVPA', populationDeviation),
  AVEDEV: list('AVEDEV', exactly(averageDeviation)),
  DEVSQ: list('DEVSQ', exactly(squaredDeviations)),
  GEOMEAN: list('GEOMEAN', { variadic: geometricMean }),
  HARMEAN: list('HARMEAN', exactly(harmonicMean)),
  STANDARDIZE: exactly(standardize),
  PERMUT: { binary: (n, k, env) => decimal(permut(truncated(n), truncated(k), env.digits)) },
  PERMUTATIONA: { binary: (n, k, env) => decimal(permutationsWithRepetition(truncated(n), truncated(k), env.digits)) },
  LARGE: rankedValue(true),
  SMALL: rankedValue(false),
  'PERCENTILE.INC': exactArrays(args => percentileInc(numbers(args[0], 'PERCENTILE.INC'), fraction(args[1]))),
  'PERCENTILE.EXC': exactArrays(args => percentileExc(numbers(args[0], 'PERCENTILE.EXC'), fraction(args[1]))),
  'QUARTILE.INC': exactArrays(args => quartile(numbers(args[0], 'QUARTILE.INC'), fraction(args[1]), true)),
  'QUARTILE.EXC': exactArrays(args => quartile(numbers(args[0], 'QUARTILE.EXC'), fraction(args[1]), false)),
  'PERCENTRANK.INC': exactArrays((args, env) =>
    percentRank(numbers(args[0], 'PERCENTRANK.INC'), fraction(args[1]), significance(args[2]), true, env.digits),
  ),
  'PERCENTRANK.EXC': exactArrays((args, env) =>
    percentRank(numbers(args[0], 'PERCENTRANK.EXC'), fraction(args[1]), significance(args[2]), false, env.digits),
  ),
  TRIMMEAN: exactArrays(args => trimMean(numbers(args[0], 'TRIMMEAN'), fraction(args[1]))),
  PROB: exactArrays(args => {
    const lower = fraction(args[2]);
    const upper = args[3] === undefined ? lower : fraction(args[3]);
    return prob(...pairs(args, 0, 'PROB'), lower, upper);
  }),
  CORREL: correlation('CORREL'),
  PEARSON: correlation('PEARSON'),
  RSQ: exactArrays(args => signedSquare(...pairs(args, 0, 'RSQ', '#N/A'), 'RSQ').square),
  SLOPE: exactArrays(args => line(...pairs(args, 0, 'SLOPE', '#N/A'), 'SLOPE').slope),
  INTERCEPT: exactArrays(args => line(...pairs(args, 0, 'INTERCEPT', '#N/A'), 'INTERCEPT').intercept),
  STEYX: {
    arrays: (args: readonly Arg[], env: DecimalEnv) =>
      signedRoot(steyxSquare(...pairs(args, 0, 'STEYX')), false, env),
  },
  'COVARIANCE.P': exactArrays(args => covariance(...pairs(args, 0, 'COVARIANCE.P'), 0)),
  'COVARIANCE.S': exactArrays(args => covariance(...pairs(args, 0, 'COVARIANCE.S'), 1)),
  FORECAST: forecast('FORECAST'),
  'FORECAST.LINEAR': forecast('FORECAST.LINEAR'),
};
