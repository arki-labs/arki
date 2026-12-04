/**
 * Float implementations of the math & trigonometry functions. The type requires one for every name.
 * Values are IEEE doubles, as in Excel. Where Excel's rule differs from the
 * plain math (ROUND's 15-digit step, MOD's sign, ATAN2's argument order, a
 * function with no value at a point) the function throws `ExcelError`; an
 * overflow is #NUM! through the float domain.
 */
import { determinant } from '@arki/math/linear-algebra';
import { round, roundTo, roundToSignificant } from '@arki/math/number';
import type { RoundingMode } from '@arki/math/rounding';
import { sum } from '@arki/math/stats';

import type { ArrayArgument } from '../../arrays.js';
import type { FloatFunction } from '../../float.js';
import { ExcelError } from '../errors.js';
import { floatList } from '../lists.js';
import type { FloatTable } from '../tables.js';
import type { mathTrigNames } from './names.js';
import type { DigitCheck } from './rules.js';
import { arrayMathTrig, arrayOf, isNumber, onlyNumbers, squareArray, valueOf } from './arrays.js';
import { combin, combina, fact, factDouble, gcdOf, lcmOf, MULTIPLE_RULES, multinomial } from './rules.js';

/** Excel keeps 15 significant digits; ROUND, ROUNDUP and ROUNDDOWN round that value, so ROUND(1.005, 2) is 1.01. */
const EXCEL_DIGITS = 15;

/** The widest `places` `round` takes; any double is already whole or zero well inside it. */
const MAX_PLACES = 1000;

/** COT, CSC, SEC and their hyperbolic forms take |x| below 2^27 (Excel's documented limit). */
const TRIG_LIMIT = 2 ** 27;

/** A double holds at most 309 integer digits. */
const DOUBLE_DIGITS = 309;

function noValue(name: string, why: string): ExcelError {
  return new ExcelError('#NUM!', `${name} ${why}`);
}

function divideByZero(name: string): ExcelError {
  return new ExcelError('#DIV/0!', `${name} divides by zero`);
}

/** An integer result as a double; past the largest double it is #NUM!. */
const withinDouble: DigitCheck = digits => {
  if (digits > DOUBLE_DIGITS) throw noValue('The result', 'is too large for a number');
};

/** Excel truncates an integer argument toward zero. */
function whole(value: number): bigint {
  return BigInt(Math.trunc(value));
}

function toDouble(name: string, value: bigint): number {
  const result = Number(value);
  if (!Number.isFinite(result)) throw noValue(name, 'is too large for a number');
  return result;
}

/** A digits argument: truncated, and clamped where every result is already the same. */
function placesOf(digits: number): number {
  return Math.max(-MAX_PLACES, Math.min(MAX_PLACES, Math.trunc(digits)));
}

function rounding(mode: RoundingMode): FloatFunction {
  return (value: number, digits: number) => round(roundToSignificant(value, EXCEL_DIGITS), placesOf(digits), mode);
}

/** A significance function: round to a multiple of |significance| in the rule's direction. */
function multiple(name: keyof typeof MULTIPLE_RULES): FloatFunction {
  return (value: number, significance = 1, mode = 0) => {
    const direction = MULTIPLE_RULES[name](Math.sign(value), Math.sign(significance), mode !== 0);
    return direction === 'zero' ? 0 : roundTo(value, Math.abs(significance), direction);
  };
}

/** EVEN and ODD: away from zero to the next integer of that parity. */
function parity(odd: boolean): FloatFunction {
  return (value: number) => {
    let magnitude = Math.ceil(Math.abs(value));
    if ((magnitude % 2 === 1) !== odd) magnitude += 1;
    return value < 0 ? -magnitude : magnitude;
  };
}

/** COT, CSC, SEC and the hyperbolic ones: |x| < 2^27, and a zero denominator is #DIV/0!. */
function reciprocal(name: string, f: (x: number) => number): FloatFunction {
  return (x: number) => {
    if (Math.abs(x) >= TRIG_LIMIT) throw noValue(name, 'needs |x| < 2^27');
    const denominator = f(x);
    if (denominator === 0) throw divideByZero(name);
    return 1 / denominator;
  };
}

function inverseSine(name: string, f: (x: number) => number): FloatFunction {
  return (x: number) => {
    if (Math.abs(x) > 1) throw noValue(name, `needs -1 <= x <= 1, got ${x}`);
    return f(x);
  };
}

/** LOG(number, [base = 10]). Bases 10 and 2 use the exact-at-powers functions: LOG(1000) is 3. */
function logarithm(x: number, base = 10): number {
  if (x <= 0 || base <= 0) throw noValue('LOG', 'needs a number and a base above 0');
  if (base === 1) throw divideByZero('LOG with base 1');
  if (base === 10) return Math.log10(x);
  if (base === 2) return Math.log2(x);
  return Math.log(x) / Math.log(base);
}

/** POWER is Excel's `^`: 0^0 is #NUM!, 0 to a negative power #DIV/0!, a negative base to a fraction #NUM!. */
function power(base: number, exponent: number): number {
  if (base === 0 && exponent === 0) throw noValue('POWER(0, 0)', 'has no value in Excel');
  if (base === 0 && exponent < 0) throw divideByZero('POWER(0, negative)');
  const result = base ** exponent;
  if (Number.isNaN(result)) throw noValue('POWER', `has no real value for ${base}^${exponent}`);
  return result;
}

const FLOAT_ARRAYS = arrayMathTrig({
  isValue: isNumber,
  zero: 0,
  plus: (a, b) => a + b,
  minus: (a, b) => a - b,
  times: (a, b) => a * b,
});

/**
 * SERIESSUM(x, n, m, coefficients): Σ aᵢ·x^(n + i·m). With x = 0 every term
 * is 0, except that 0^0 is #NUM! (LibreOffice notes Excel does the same).
 * A coefficient written TRUE or FALSE is #VALUE! (Microsoft: any nonnumeric
 * argument).
 */
function seriesSum(...args: (number | ArrayArgument<number>)[]): number {
  const x = valueOf(args[0], isNumber);
  const n = valueOf(args[1], isNumber);
  const m = valueOf(args[2], isNumber);
  if (x === 0 && n === 0) throw noValue('SERIESSUM', 'starts with 0^0, which has no value in Excel');
  if (x === 0) return 0;
  let total = 0;
  let exponent = n;
  for (const coefficient of onlyNumbers('SERIESSUM', arrayOf(args[3], isNumber)).values) {
    total += coefficient * x ** exponent;
    exponent += m;
  }
  if (!Number.isFinite(total)) throw noValue('SERIESSUM', 'has no real value here');
  return total;
}

/** MDETERM: LU with partial pivoting in doubles, as Excel computes it (about 16 digits). */
function matrixDeterminant(...args: (number | ArrayArgument<number>)[]): number {
  const { rows, values } = squareArray(args[0], isNumber);
  const matrix: number[][] = [];
  for (let row = 0; row < rows; row++) matrix.push(values.slice(row * rows, (row + 1) * rows));
  return determinant(matrix);
}

export const mathTrigFloat: FloatTable<typeof mathTrigNames> = {
  ABS: Math.abs,
  SIGN: (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0),
  INT: Math.floor,
  TRUNC: (value: number, digits = 0) => round(value, placesOf(digits), 'down'),
  EXP: Math.exp,
  LN: (x: number) => {
    if (x <= 0) throw noValue('LN', `needs a number above 0, got ${x}`);
    return Math.log(x);
  },
  LOG: logarithm,
  LOG10: (x: number) => {
    if (x <= 0) throw noValue('LOG10', `needs a number above 0, got ${x}`);
    return Math.log10(x);
  },
  SQRT: (x: number) => {
    if (x < 0) throw noValue('SQRT', `needs a number >= 0, got ${x}`);
    return Math.sqrt(x);
  },
  SQRTPI: (x: number) => {
    if (x < 0) throw noValue('SQRTPI', `needs a number >= 0, got ${x}`);
    return Math.sqrt(x * Math.PI);
  },
  PI: () => Math.PI,
  POWER: power,
  SIN: Math.sin,
  COS: Math.cos,
  TAN: Math.tan,
  ASIN: inverseSine('ASIN', Math.asin),
  ACOS: inverseSine('ACOS', Math.acos),
  ATAN: Math.atan,
  // ATAN2(x, y): Excel puts x first, the reverse of Math.atan2.
  ATAN2: (x: number, y: number) => {
    if (x === 0 && y === 0) throw divideByZero('ATAN2(0, 0)');
    return Math.atan2(y, x);
  },
  SINH: Math.sinh,
  COSH: Math.cosh,
  TANH: Math.tanh,
  ASINH: Math.asinh,
  ACOSH: (x: number) => {
    if (x < 1) throw noValue('ACOSH', `needs a number >= 1, got ${x}`);
    return Math.acosh(x);
  },
  ATANH: (x: number) => {
    if (Math.abs(x) >= 1) throw noValue('ATANH', `needs -1 < x < 1, got ${x}`);
    return Math.atanh(x);
  },
  COT: reciprocal('COT', Math.tan),
  COTH: reciprocal('COTH', Math.tanh),
  CSC: reciprocal('CSC', Math.sin),
  CSCH: reciprocal('CSCH', Math.sinh),
  SEC: reciprocal('SEC', Math.cos),
  SECH: reciprocal('SECH', Math.cosh),
  ACOT: (x: number) => Math.PI / 2 - Math.atan(x),
  ACOTH: (x: number) => {
    if (Math.abs(x) <= 1) throw noValue('ACOTH', `needs |x| > 1, got ${x}`);
    return Math.log((x + 1) / (x - 1)) / 2;
  },
  DEGREES: (x: number) => (x * 180) / Math.PI,
  RADIANS: (x: number) => (x * Math.PI) / 180,
  ROUND: rounding('halfUp'),
  ROUNDUP: rounding('up'),
  ROUNDDOWN: rounding('down'),
  MROUND: multiple('MROUND'),
  CEILING: multiple('CEILING'),
  'CEILING.MATH': multiple('CEILING.MATH'),
  'CEILING.PRECISE': multiple('CEILING.PRECISE'),
  'ISO.CEILING': multiple('ISO.CEILING'),
  FLOOR: multiple('FLOOR'),
  'FLOOR.MATH': multiple('FLOOR.MATH'),
  'FLOOR.PRECISE': multiple('FLOOR.PRECISE'),
  EVEN: parity(false),
  ODD: parity(true),
  // n - d·INT(n/d): the result takes the divisor's sign.
  MOD: (n: number, d: number) => {
    if (d === 0) throw divideByZero('MOD');
    return n - d * Math.floor(n / d);
  },
  QUOTIENT: (n: number, d: number) => {
    if (d === 0) throw divideByZero('QUOTIENT');
    return Math.trunc(n / d);
  },
  FACT: (n: number) => toDouble('FACT', fact(whole(n), withinDouble)),
  FACTDOUBLE: (n: number) => toDouble('FACTDOUBLE', factDouble(whole(n), withinDouble)),
  COMBIN: (n: number, k: number) => toDouble('COMBIN', combin(whole(n), whole(k), withinDouble)),
  COMBINA: (n: number, k: number) => toDouble('COMBINA', combina(whole(n), whole(k), withinDouble)),
  MULTINOMIAL: floatList('MULTINOMIAL', values =>
    toDouble('MULTINOMIAL', multinomial(values.map(value => whole(value)), withinDouble)),
  ),
  GCD: floatList('GCD', values => toDouble('GCD', gcdOf(values.map(value => whole(value))))),
  LCM: floatList('LCM', values => toDouble('LCM', lcmOf(values.map(value => whole(value)), withinDouble))),
  SUM: floatList('SUM', values => sum(values)),
  // Excel: PRODUCT of no numbers (only TRUE or FALSE inside arrays) is 0, not the empty product 1.
  PRODUCT: floatList('PRODUCT', values =>
    values.length === 0 ? 0 : values.reduce((product, value) => product * value, 1),
  ),
  SUMSQ: floatList('SUMSQ', values => sum(values.map(value => value * value))),
  SUMPRODUCT: { arrays: (...args) => FLOAT_ARRAYS.SUMPRODUCT(args) },
  SUMX2MY2: { arrays: (...args) => FLOAT_ARRAYS.SUMX2MY2(args) },
  SUMX2PY2: { arrays: (...args) => FLOAT_ARRAYS.SUMX2PY2(args) },
  SUMXMY2: { arrays: (...args) => FLOAT_ARRAYS.SUMXMY2(args) },
  SERIESSUM: { arrays: seriesSum },
  MDETERM: { arrays: matrixDeterminant },
};
