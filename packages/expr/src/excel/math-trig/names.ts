/**
 * Math & trigonometry functions of the Excel language: names, arities and step costs,
 * no numeric code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `sum` reads as `SUM`. Optional arguments widen the arity
 * (`LOG(x, [base])` is `[1, 2]`); each domain applies Excel's default.
 */
import type { Node } from '../../ast.js';
import type { ExcelNames } from '../tables.js';

/** Excel's limit on the arguments of one call. */
const MAX_ARGUMENTS = 255;

/**
 * A list function: `number1, [number2], …`, each a value or an array
 * constant (`SUM({1,2,3})`). `../lists.ts` holds how each one reads TRUE and
 * FALSE inside an array.
 */
const LIST = { arity: [1, MAX_ARGUMENTS], arrayArguments: { from: 0 } } as const;

/** MDETERM takes at most 73 rows by 73 columns (Excel's documented limit); a larger array is #VALUE!. */
export const MAX_DETERMINANT_SIZE = 73;

/**
 * MDETERM eliminates an n×n array in about n³ steps, so a call counts n³
 * against the steps budget. A non-square or too large array is #VALUE! before
 * any elimination, and a scalar (a 1×1 array) costs nothing extra.
 */
function determinantCost(args: readonly Node[]): number {
  const array = args[0];
  if (array?.kind !== 'array') return 0;
  const size = array.rows.length;
  if (size !== array.rows[0]?.length || size > MAX_DETERMINANT_SIZE) return 0;
  return size ** 3;
}

export const mathTrigNames = {
  ABS: { arity: 1 },
  SIGN: { arity: 1 },
  INT: { arity: 1 },
  TRUNC: { arity: [1, 2] },
  EXP: { arity: 1 },
  LN: { arity: 1 },
  LOG: { arity: [1, 2] },
  LOG10: { arity: 1 },
  SQRT: { arity: 1 },
  SQRTPI: { arity: 1 },
  PI: { arity: 0 },
  POWER: { arity: 2 },
  SIN: { arity: 1 },
  COS: { arity: 1 },
  TAN: { arity: 1 },
  ASIN: { arity: 1 },
  ACOS: { arity: 1 },
  ATAN: { arity: 1 },
  ATAN2: { arity: 2 },
  SINH: { arity: 1 },
  COSH: { arity: 1 },
  TANH: { arity: 1 },
  ASINH: { arity: 1 },
  ACOSH: { arity: 1 },
  ATANH: { arity: 1 },
  COT: { arity: 1 },
  COTH: { arity: 1 },
  CSC: { arity: 1 },
  CSCH: { arity: 1 },
  SEC: { arity: 1 },
  SECH: { arity: 1 },
  ACOT: { arity: 1 },
  ACOTH: { arity: 1 },
  DEGREES: { arity: 1 },
  RADIANS: { arity: 1 },
  ROUND: { arity: 2 },
  ROUNDUP: { arity: 2 },
  ROUNDDOWN: { arity: 2 },
  MROUND: { arity: 2 },
  CEILING: { arity: 2 },
  'CEILING.MATH': { arity: [1, 3] },
  'CEILING.PRECISE': { arity: [1, 2] },
  'ISO.CEILING': { arity: [1, 2] },
  FLOOR: { arity: 2 },
  'FLOOR.MATH': { arity: [1, 3] },
  'FLOOR.PRECISE': { arity: [1, 2] },
  EVEN: { arity: 1 },
  ODD: { arity: 1 },
  MOD: { arity: 2 },
  QUOTIENT: { arity: 2 },
  FACT: { arity: 1 },
  FACTDOUBLE: { arity: 1 },
  COMBIN: { arity: 2 },
  COMBINA: { arity: 2 },
  MULTINOMIAL: LIST,
  GCD: LIST,
  LCM: LIST,
  SUM: LIST,
  PRODUCT: LIST,
  SUMSQ: LIST,
  /** `SUMPRODUCT(array1, [array2], …)`: the sum of the products of matching values; the arrays share one shape. */
  SUMPRODUCT: { arity: [1, MAX_ARGUMENTS], arrayArguments: { from: 0 } },
  /** `SUMX2MY2(array_x, array_y)`: the sum of x² − y² over matching values. */
  SUMX2MY2: { arity: 2, arrayArguments: [0, 1] },
  /** `SUMX2PY2(array_x, array_y)`: the sum of x² + y² over matching values. */
  SUMX2PY2: { arity: 2, arrayArguments: [0, 1] },
  /** `SUMXMY2(array_x, array_y)`: the sum of (x − y)² over matching values. */
  SUMXMY2: { arity: 2, arrayArguments: [0, 1] },
  /** `SERIESSUM(x, n, m, coefficients)`: the power series a₁·xⁿ + a₂·x^(n+m) + … */
  SERIESSUM: { arity: 4, arrayArguments: [3] },
  /** `MDETERM(array)`: the determinant of a square array. */
  MDETERM: { arity: 1, arrayArguments: [0], extraCost: determinantCost },
} as const satisfies ExcelNames;

/** A math & trigonometry function name, in Excel's spelling. */
export type MathTrigName = Extract<keyof typeof mathTrigNames, string>;
