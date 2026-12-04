/**
 * Statistical functions of the Excel language: names, arities and step costs,
 * no numeric code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `sum` reads as `SUM`.
 *
 * Costs: a closed form is 1 step. A cumulative distribution sums a series or
 * a continued fraction (about 10 steps); an inverse searches over that
 * cumulative distribution (about 50 steps). The costs keep `sample` over many
 * points inside the `steps` budget.
 *
 * The array functions take array constants (`LARGE({3,5,4}, 2)`) in the
 * positions `arrayArguments` names; each array value counts one more step. A
 * scalar there is a 1×1 array, as Excel reads it.
 */
import type { ExcelNames } from '../tables.js';

/**
 * Excel takes 1 to 255 values in a list function such as `AVERAGE`, each a
 * value or an array constant (`AVERAGE({1,2}, 3)`). `../lists.ts` holds how
 * each one reads TRUE and FALSE inside an array.
 */
const LIST = { arity: [1, 255], arrayArguments: { from: 0 } } as const;
const SERIES = 10;
const SEARCH = 50;
/** An array of data, then scalars: `LARGE(array, k)`. */
const DATA = { arity: 2, arrayArguments: [0] } as const;
/** Two arrays of paired data: `CORREL(array1, array2)`. */
const PAIRS = { arity: 2, arrayArguments: [0, 1] } as const;

export const statisticalNames = {
  // Lists of numbers.
  AVERAGE: LIST,
  AVERAGEA: LIST,
  MEDIAN: LIST,
  MAX: LIST,
  MAXA: LIST,
  MIN: LIST,
  MINA: LIST,
  'MODE.SNGL': LIST,
  COUNT: LIST,
  COUNTA: LIST,
  'VAR.S': LIST,
  'VAR.P': LIST,
  VARA: LIST,
  VARPA: LIST,
  'STDEV.S': LIST,
  'STDEV.P': LIST,
  STDEVA: LIST,
  STDEVPA: LIST,
  AVEDEV: LIST,
  DEVSQ: LIST,
  GEOMEAN: LIST,
  HARMEAN: LIST,
  SKEW: LIST,
  'SKEW.P': LIST,
  KURT: LIST,
  // Normal distribution.
  'NORM.DIST': { arity: 4 },
  'NORM.INV': { arity: 3 },
  'NORM.S.DIST': { arity: 2 },
  'NORM.S.INV': { arity: 1 },
  STANDARDIZE: { arity: 3 },
  GAUSS: { arity: 1 },
  PHI: { arity: 1 },
  'CONFIDENCE.NORM': { arity: 3 },
  // Student's t distribution.
  'T.DIST': { arity: 3, cost: SERIES },
  'T.DIST.RT': { arity: 2, cost: SERIES },
  'T.DIST.2T': { arity: 2, cost: SERIES },
  'T.INV': { arity: 2, cost: SEARCH },
  'T.INV.2T': { arity: 2, cost: SEARCH },
  'CONFIDENCE.T': { arity: 3, cost: SEARCH },
  // Chi-square and F distributions.
  'CHISQ.DIST': { arity: 3, cost: SERIES },
  'CHISQ.DIST.RT': { arity: 2, cost: SERIES },
  'CHISQ.INV': { arity: 2, cost: SEARCH },
  'CHISQ.INV.RT': { arity: 2, cost: SEARCH },
  'F.DIST': { arity: 4, cost: SERIES },
  'F.DIST.RT': { arity: 3, cost: SERIES },
  'F.INV': { arity: 3, cost: SEARCH },
  'F.INV.RT': { arity: 3, cost: SEARCH },
  // Other continuous distributions.
  'EXPON.DIST': { arity: 3 },
  'GAMMA.DIST': { arity: 4, cost: SERIES },
  'GAMMA.INV': { arity: 3, cost: SEARCH },
  'BETA.DIST': { arity: [4, 6], cost: SERIES },
  'BETA.INV': { arity: [3, 5], cost: SEARCH },
  'LOGNORM.DIST': { arity: 4 },
  'LOGNORM.INV': { arity: 3 },
  'WEIBULL.DIST': { arity: 4 },
  // Discrete distributions.
  'BINOM.DIST': { arity: 4, cost: SERIES },
  'BINOM.DIST.RANGE': { arity: [3, 4], cost: SERIES },
  'BINOM.INV': { arity: 3, cost: SEARCH },
  'POISSON.DIST': { arity: 3, cost: SERIES },
  'HYPGEOM.DIST': { arity: 5, cost: SERIES },
  'NEGBINOM.DIST': { arity: 4, cost: SERIES },
  // Gamma function, Fisher transformation, permutations.
  GAMMA: { arity: 1 },
  GAMMALN: { arity: 1 },
  'GAMMALN.PRECISE': { arity: 1 },
  FISHER: { arity: 1 },
  FISHERINV: { arity: 1 },
  PERMUT: { arity: 2 },
  PERMUTATIONA: { arity: 2 },
  // An array of data and a scalar.
  LARGE: DATA,
  SMALL: DATA,
  'PERCENTILE.INC': DATA,
  'PERCENTILE.EXC': DATA,
  'QUARTILE.INC': DATA,
  'QUARTILE.EXC': DATA,
  'PERCENTRANK.INC': { arity: [2, 3], arrayArguments: [0] },
  'PERCENTRANK.EXC': { arity: [2, 3], arrayArguments: [0] },
  TRIMMEAN: DATA,
  PROB: { arity: [3, 4], arrayArguments: [0, 1] },
  'Z.TEST': { arity: [2, 3], arrayArguments: [0] },
  // Two arrays: paired data, or two samples for a test.
  CORREL: PAIRS,
  PEARSON: PAIRS,
  RSQ: PAIRS,
  SLOPE: PAIRS,
  INTERCEPT: PAIRS,
  STEYX: PAIRS,
  'COVARIANCE.P': PAIRS,
  'COVARIANCE.S': PAIRS,
  FORECAST: { arity: 3, arrayArguments: [1, 2] },
  'FORECAST.LINEAR': { arity: 3, arrayArguments: [1, 2] },
  'T.TEST': { arity: 4, arrayArguments: [0, 1], cost: SERIES },
  'F.TEST': { ...PAIRS, cost: SERIES },
  'CHISQ.TEST': { ...PAIRS, cost: SERIES },
} as const satisfies ExcelNames;
