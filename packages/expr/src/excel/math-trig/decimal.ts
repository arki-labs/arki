/**
 * Decimal implementations of the math & trigonometry functions. A name left out is `not-in-domain` in Decimal.
 * The exact set comes from `exact-table.ts`. POWER, SQRT, EXP, LN, LOG, LOG10, PI,
 * SQRTPI, DEGREES and RADIANS round to the caller's `{ scale, rounding }`, as the
 * Decimal domain's own `sqrt`, `ln` and `pi` do: with the default rounding
 * `'unnecessary'` an inexact result throws `RoundingNecessaryError`.
 */
import type { Decimal } from '@arki/math/decimal';
import { decimal, isDecimal } from '@arki/math/decimal';
import { exp, ln, PI, sqrt } from '@arki/math/decimal-math';
import type { RoundingMode } from '@arki/math/rounding';

import type { ArrayArgument } from '../../arrays.js';
import type { Context, DecimalEnv } from '../../decimal-builtins.js';
import type { Builtin } from '../../exact.js';
import { atScale, irrational, logarithm, power } from '../../decimal-builtins.js';
import { ExcelError } from '../errors.js';
import type { DecimalTable } from '../tables.js';
import type { ExactOps } from './exact-table.js';
import type { mathTrigNames } from './names.js';
import { squareArray } from './arrays.js';
import { exactDeterminant } from './determinant.js';
import { exactMathTrig } from './exact-table.js';

type DecimalBuiltin = Builtin<Decimal, Context>;

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

const DECIMAL_OPS: ExactOps<Decimal> = {
  isValue: isDecimal,
  integer: value => decimal(value),
  quotient: (a, b, mode) => a.dividedBy(b, { scale: 0, rounding: mode }).toBigInt(),
  // A value with no more fraction digits than asked keeps its own scale: ROUND(2.5, 3) is 2.5, not 2.500.
  places: (value, digits, mode) => {
    if (digits >= value.scale) return value;
    if (digits >= 0) return value.toScale(digits, mode);
    const unit = pow10(-digits);
    return decimal(value.dividedBy(decimal(unit), { scale: 0, rounding: mode }).toBigInt() * unit);
  },
  plus: (a, b) => a.plus(b),
  minus: (a, b) => a.minus(b),
  times: (a, b) => a.times(b),
  sign: value => value.sign(),
  negate: value => value.negated(),
};

/** Digits left of the point, at least 0. */
function integerDigits(value: Decimal): number {
  const coefficient = value.coefficient < 0n ? -value.coefficient : value.coefficient;
  return Math.max(0, coefficient.toString().length - value.scale);
}

/** Rounds half-even at `digits`: the inner step of an `irrational` approximation. */
function halfEven(digits: number): { readonly scale: number; readonly rounding: RoundingMode } {
  return { scale: digits, rounding: 'halfEven' };
}

/** POWER(number, power): Excel's `^`, so 0^0 is #NUM! and 0 to a negative power is #DIV/0!. */
function excelPower(a: Decimal, b: Decimal, env: DecimalEnv): Decimal {
  if (a.isZero() && b.isZero()) throw new ExcelError('#NUM!', 'POWER(0, 0) has no value in Excel');
  return power(a, b, env);
}

/** LOG(number, [base = 10]); a base of 1 divides by ln 1 = 0. */
function excelLogarithm(x: Decimal, base: Decimal, env: DecimalEnv): Decimal {
  if (base.eq(1)) throw new ExcelError('#DIV/0!', 'LOG with base 1 divides by zero');
  return logarithm(x, base, env);
}

const TEN = decimal(10);

const CONTEXT_ROUNDED = {
  POWER: { binary: excelPower },
  SQRT: {
    unary: (x, env) =>
      atScale(
        env,
        context => sqrt(x, context),
        result => result.times(result).eq(x),
      ),
  },
  EXP: { unary: (x, env) => atScale(env, context => exp(x, context), () => x.isZero()) },
  LN: { unary: (x, env) => atScale(env, context => ln(x, context), () => x.eq(1)) },
  LOG: { unary: (x, env) => excelLogarithm(x, TEN, env), binary: excelLogarithm },
  LOG10: { unary: (x, env) => excelLogarithm(x, TEN, env) },
  PI: { variadic: (_args, env) => irrational('PI()', PI)(env) },
  // √(n·π): π gets enough extra digits that its error moves the root by under half a unit.
  SQRTPI: {
    unary: (n, env) => {
      if (n.isNegative()) throw new ExcelError('#NUM!', `SQRTPI needs a number >= 0, got ${n.toString()}`);
      if (n.isZero()) return n;
      const extra = Math.ceil(integerDigits(n) / 2) + 1;
      return irrational('SQRTPI', digits => sqrt(n.times(PI(digits + extra)), halfEven(digits)))(env);
    },
  },
  DEGREES: {
    unary: (x, env) => {
      if (x.isZero()) return x;
      const extra = integerDigits(x) + 3;
      return irrational('DEGREES', digits => x.times(180).dividedBy(PI(digits + extra), halfEven(digits)))(env);
    },
  },
  RADIANS: {
    unary: (x, env) => {
      if (x.isZero()) return x;
      const extra = integerDigits(x) + 1;
      return irrational('RADIANS', digits => x.times(PI(digits + extra)).dividedBy(180, halfEven(digits)))(env);
    },
  },
} as const satisfies Partial<Record<keyof typeof mathTrigNames, DecimalBuiltin>>;

/** MDETERM: exact, since a determinant of decimals is a sum of their products. */
function exactDecimalDeterminant(args: readonly (Decimal | ArrayArgument<Decimal>)[]): Decimal {
  const { rows, columns, values, logical } = squareArray(args[0], isDecimal);
  return exactDeterminant({ rows, columns, values: values.map(value => value.toRational()), logical }).toDecimal();
}

export const mathTrigDecimal: DecimalTable<typeof mathTrigNames> = {
  ...exactMathTrig(DECIMAL_OPS),
  ...CONTEXT_ROUNDED,
  MDETERM: { arrays: exactDecimalDeterminant },
};
