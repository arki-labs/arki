/**
 * The Decimal steps that `@arki/expr/decimal` and the Excel Decimal table
 * (`excel/math-trig/decimal.ts`) share: when a result is exact, the power
 * rule, logarithms and the rounding loop for a value with infinitely many
 * digits. Internal: no package entry exports this file.
 */
import type { Decimal } from '@arki/math/decimal';
import { decimal } from '@arki/math/decimal';
import { log, pow } from '@arki/math/decimal-math';
import { ResourceLimitError, RoundingNecessaryError } from '@arki/math/errors';

import type { DecimalContext } from './decimal.js';
import type { Env } from './exact.js';
import { log10Abs, powerBudget, powersEqual, unitPower } from './exact.js';

export type Context = Required<DecimalContext>;
export type DecimalEnv = Env<Context>;

/** Digits of the larger part: the coefficient or the fraction digits (`0.1^n` has n of them). */
function size(value: Decimal): number {
  return Math.max(log10Abs(value.coefficient), value.scale);
}

/** Whether 1/value terminates: its only prime factors are 2 and 5. */
export function onlyTwosAndFives(value: bigint): boolean {
  let rest = value < 0n ? -value : value;
  if (rest === 0n) return true;
  rest /= rest & -rest;
  while (rest % 5n === 0n) rest /= 5n;
  return rest === 1n;
}

/** A function result at `scale`. It is exact when rounding is `'unnecessary'` (math throws otherwise) or `isExact` says so. */
export function atScale(
  env: DecimalEnv,
  compute: (context: Context) => Decimal,
  isExact: (result: Decimal) => boolean,
): Decimal {
  const result = compute(env.settings);
  if (env.exact && env.settings.rounding !== 'unnecessary' && !isExact(result)) env.exact = false;
  return result;
}

export function power(a: Decimal, b: Decimal, env: DecimalEnv): Decimal {
  if (!b.isInteger()) {
    powerBudget(size(a), Number(b.toString()), env.digits);
    const exponent = b.toRational();
    return atScale(
      env,
      context => pow(a, b, context),
      result => powersEqual(result.toRational(), exponent.denominator, a.toRational(), exponent.numerator),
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

/** log_base(x) = r is exact when x^q = base^p, with r = p/q. */
export function logIsExact(x: Decimal, base: Decimal, result: Decimal): boolean {
  const r = result.toRational();
  return powersEqual(x.toRational(), r.denominator, base.toRational(), r.numerator);
}

export function logarithm(x: Decimal, base: Decimal, env: DecimalEnv): Decimal {
  return atScale(
    env,
    context => log(x, base, context),
    result => logIsExact(x, base, result),
  );
}

/** A value with infinitely many digits (π, e, √(n·π)) at `scale` in the caller's rounding mode, from a few guard digits more (Ziv's strategy). */
export function irrational(name: string, digits: (scale: number) => Decimal): (env: DecimalEnv) => Decimal {
  return env => {
    const { scale, rounding } = env.settings;
    if (rounding === 'unnecessary') {
      throw new RoundingNecessaryError(`${name} has infinitely many digits: pass a rounding mode such as "halfEven"`);
    }
    env.exact = false;
    for (let guard = 4; guard <= 1024; guard *= 2) {
      // Within half a unit of its last digit, so the true value lies in [approximation ± unit].
      const approximation = digits(scale + guard);
      const unit = decimal(`1e-${scale + guard}`);
      const low = approximation.minus(unit).toScale(scale, rounding);
      if (low.eq(approximation.plus(unit).toScale(scale, rounding))) return low;
    }
    throw new ResourceLimitError(`${name} could not be rounded at scale ${scale}`);
  };
}
