/**
 * Decimal implementations of the math & trigonometry functions. A name left out is `not-in-domain` in Decimal.
 * The exact set comes from `exact-table.ts`. POWER, SQRT, EXP, LN, LOG, LOG10, PI,
 * SQRTPI, DEGREES and RADIANS round to the caller's `{ scale, rounding }`, as the
 * Decimal domain's own `sqrt`, `ln` and `pi` do: with the default rounding
 * `'unnecessary'` an inexact result throws `RoundingNecessaryError`.
 */
import type { Decimal } from '@arki/math/decimal';
import { decimal } from '@arki/math/decimal';
import { exp, ln, log, PI, pow, sqrt } from '@arki/math/decimal-math';
import { ResourceLimitError, RoundingNecessaryError } from '@arki/math/errors';
import type { RoundingMode } from '@arki/math/rounding';

import type { DecimalContext } from '../../decimal.js';
import type { Builtin, Env } from '../../exact.js';
import { log10Abs, powerBudget, powersEqual, unitPower } from '../../exact.js';
import { ExcelError } from '../errors.js';
import type { DecimalTable } from '../tables.js';
import type { ExactOps } from './exact-table.js';
import { exactMathTrig } from './exact-table.js';
import type { mathTrigNames } from './names.js';

type DecimalEnv = Env<Required<DecimalContext>>;
type DecimalBuiltin = Builtin<Decimal, Required<DecimalContext>>;

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

const DECIMAL_OPS: ExactOps<Decimal> = {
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

/**
 * A result computed at `scale`. It stays exact when the rounding is
 * `'unnecessary'` (math throws otherwise) or `isExact` says so.
 */
function atScale(env: DecimalEnv, result: Decimal, isExact: (result: Decimal) => boolean): Decimal {
  if (env.exact && env.settings.rounding !== 'unnecessary' && !isExact(result)) env.exact = false;
  return result;
}

/** Digits of the larger part: the coefficient or the fraction digits. */
function size(value: Decimal): number {
  return Math.max(log10Abs(value.coefficient), value.scale);
}

/** Digits left of the point, at least 0. */
function integerDigits(value: Decimal): number {
  const coefficient = value.coefficient < 0n ? -value.coefficient : value.coefficient;
  return Math.max(0, coefficient.toString().length - value.scale);
}

/** Whether 1/value terminates: its only prime factors are 2 and 5. */
function onlyTwosAndFives(value: bigint): boolean {
  let rest = value < 0n ? -value : value;
  if (rest === 0n) return true;
  rest /= rest & -rest;
  while (rest % 5n === 0n) rest /= 5n;
  return rest === 1n;
}

/** log_base(x) = r is exact when x^q = base^p, with r = p/q. */
function logIsExact(x: Decimal, base: Decimal, result: Decimal): boolean {
  const r = result.toRational();
  return powersEqual(x.toRational(), r.denominator, base.toRational(), r.numerator);
}

/**
 * A value with infinitely many digits, rounded at `scale` in the caller's mode
 * (Ziv's strategy): `approximate(digits)` is within one unit of its last digit,
 * and more guard digits are tried until both ends of that interval round alike.
 */
function irrational(name: string, env: DecimalEnv, approximate: (digits: number) => Decimal): Decimal {
  const { scale, rounding } = env.settings;
  if (rounding === 'unnecessary') {
    throw new RoundingNecessaryError(`${name} has infinitely many digits: pass a rounding mode such as "halfEven"`);
  }
  env.exact = false;
  for (let guard = 4; guard <= 1024; guard *= 2) {
    const approximation = approximate(scale + guard);
    const unit = decimal(`1e-${scale + guard}`);
    const low = approximation.minus(unit).toScale(scale, rounding);
    if (low.eq(approximation.plus(unit).toScale(scale, rounding))) return low;
  }
  throw new ResourceLimitError(`${name} could not be rounded at scale ${scale}`);
}

/** Rounds half-even at `digits`: the inner step of an `irrational` approximation. */
function halfEven(digits: number): { readonly scale: number; readonly rounding: RoundingMode } {
  return { scale: digits, rounding: 'halfEven' };
}

/** POWER(number, power): Excel's `^`, so 0^0 is #NUM! and 0 to a negative power is #DIV/0!. */
function power(a: Decimal, b: Decimal, env: DecimalEnv): Decimal {
  if (a.isZero() && b.isZero()) throw new ExcelError('#NUM!', 'POWER(0, 0) has no value in Excel');
  if (!b.isInteger()) {
    powerBudget(size(a), Number(b.toString()), env.digits);
    const exponent = b.toRational();
    return atScale(env, pow(a, b, env.settings), result =>
      powersEqual(result.toRational(), exponent.denominator, a.toRational(), exponent.numerator),
    );
  }
  const n = b.toBigInt();
  const digits = size(a);
  if (digits === 0) return decimal(unitPower(a.sign(), n));
  powerBudget(digits, Number(n), env.digits);
  if (n >= 0n || onlyTwosAndFives(a.coefficient)) return a.pow(Number(n));
  env.exact = false;
  return pow(a, b, env.settings);
}

/** LOG(number, [base = 10]); a base of 1 divides by ln 1 = 0. */
function logarithm(x: Decimal, base: Decimal, env: DecimalEnv): Decimal {
  if (base.eq(1)) throw new ExcelError('#DIV/0!', 'LOG with base 1 divides by zero');
  return atScale(env, log(x, base, env.settings), result => logIsExact(x, base, result));
}

const TEN = decimal(10);

const CONTEXT_ROUNDED = {
  POWER: { binary: power },
  SQRT: {
    unary: (x, env) => atScale(env, sqrt(x, env.settings), result => result.times(result).eq(x)),
  },
  EXP: { unary: (x, env) => atScale(env, exp(x, env.settings), () => x.isZero()) },
  LN: { unary: (x, env) => atScale(env, ln(x, env.settings), () => x.eq(1)) },
  LOG: { unary: (x, env) => logarithm(x, TEN, env), binary: logarithm },
  LOG10: { unary: (x, env) => logarithm(x, TEN, env) },
  PI: { variadic: (_args, env) => irrational('PI()', env, PI) },
  // √(n·π): π gets enough extra digits that its error moves the root by under half a unit.
  SQRTPI: {
    unary: (n, env) => {
      if (n.isNegative()) throw new ExcelError('#NUM!', `SQRTPI needs a number >= 0, got ${n.toString()}`);
      if (n.isZero()) return n;
      const extra = Math.ceil(integerDigits(n) / 2) + 1;
      return irrational('SQRTPI', env, digits => sqrt(n.times(PI(digits + extra)), halfEven(digits)));
    },
  },
  DEGREES: {
    unary: (x, env) => {
      if (x.isZero()) return x;
      const extra = integerDigits(x) + 3;
      return irrational('DEGREES', env, digits => x.times(180).dividedBy(PI(digits + extra), halfEven(digits)));
    },
  },
  RADIANS: {
    unary: (x, env) => {
      if (x.isZero()) return x;
      const extra = integerDigits(x) + 1;
      return irrational('RADIANS', env, digits => x.times(PI(digits + extra)).dividedBy(180, halfEven(digits)));
    },
  },
} as const satisfies Partial<Record<keyof typeof mathTrigNames, DecimalBuiltin>>;

export const mathTrigDecimal: DecimalTable<typeof mathTrigNames> = {
  ...exactMathTrig(DECIMAL_OPS),
  ...CONTEXT_ROUNDED,
};
