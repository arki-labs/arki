/**
 * The math & trigonometry functions with an exact meaning, written once for both
 * exact domains. Decimal and Rational each pass the few operations below; the
 * Excel rules come from `rules.ts`. A result here never rounds by itself:
 * ROUND, CEILING and the like round on purpose, to the value Excel defines.
 */
import { invariant } from '@arki/failure';
import type { RoundingMode } from '@arki/math/rounding';

import { ExprLimitError } from '../../errors.js';
import type { Builtin, Env } from '../../exact.js';
import { ExcelError } from '../errors.js';
import { exactList } from '../lists.js';
import type { ArrayOps } from './arrays.js';
import type { MathTrigName } from './names.js';
import { arrayMathTrig } from './arrays.js';
import type { DigitCheck } from './rules.js';
import { combin, combina, fact, factDouble, gcdOf, lcmOf, MULTIPLE_RULES, multinomial } from './rules.js';

/** What a domain lends the shared exact table: the array functions' operations (`./arrays.ts`), and these. */
export type ExactOps<T> = Omit<ArrayOps<T>, 'zero'> & {
  /** An integer as a value. */
  readonly integer: (value: bigint) => T;
  /** `a / b` rounded to an integer in `mode`; `b` is never zero. */
  readonly quotient: (a: T, b: T, mode: RoundingMode) => bigint;
  /** `value` rounded to `digits` fraction digits in `mode`; negative `digits` round to tens, hundreds, … */
  readonly places: (value: T, digits: number, mode: RoundingMode) => T;
  /** -1, 0 or 1. */
  readonly sign: (value: T) => number;
  readonly negate: (value: T) => T;
};

/** The settings these functions read: none, so one table serves Decimal and Rational. */
type AnyEnv = Env<unknown>;

/** The `digits` budget as a digit check: a result past it throws `ExprLimitError`. */
function budget(env: AnyEnv): DigitCheck {
  return digits => {
    if (digits > env.digits) throw new ExprLimitError('digits', env.digits, digits);
  };
}

/** The math & trigonometry functions that are exact in a domain with these operations. */
export function exactMathTrig<T>(ops: ExactOps<T>) {
  const zero = ops.integer(0n);
  const one = ops.integer(1n);
  const abs = (value: T): T => (ops.sign(value) < 0 ? ops.negate(value) : value);
  /** Excel truncates an integer argument toward zero. */
  const whole = (value: T): bigint => ops.quotient(value, one, 'down');

  /** A digits argument (ROUND, TRUNC): truncated, and held to the `digits` budget. */
  function digitsOf(value: T, env: AnyEnv): number {
    const digits = Number(whole(value));
    if (Math.abs(digits) > env.digits) throw new ExprLimitError('digits', env.digits, Math.abs(digits));
    return digits;
  }

  function rounding(mode: RoundingMode): Builtin<T, unknown> {
    return { binary: (value, digits, env) => ops.places(value, digitsOf(digits, env), mode) };
  }

  /** A significance function: round to a multiple of |significance| in the rule's direction. */
  function multiple(name: keyof typeof MULTIPLE_RULES, value: T, significance: T, mode: T = zero): T {
    const direction = MULTIPLE_RULES[name](ops.sign(value), ops.sign(significance), ops.sign(mode) !== 0);
    if (direction === 'zero') return zero;
    const step = abs(significance);
    return ops.times(ops.integer(ops.quotient(value, step, direction)), step);
  }

  /** CEILING.MATH and FLOOR.MATH: `(number, [significance = 1], [mode = 0])`. */
  function withMode(name: keyof typeof MULTIPLE_RULES): Builtin<T, unknown> {
    return {
      unary: value => multiple(name, value, one),
      binary: (value, significance) => multiple(name, value, significance),
      variadic: args => {
        const [value, significance, mode] = args;
        invariant(value !== undefined && significance !== undefined && mode !== undefined, `${name} takes 3 arguments`);
        return multiple(name, value, significance, mode);
      },
    };
  }

  /** CEILING.PRECISE, ISO.CEILING, FLOOR.PRECISE: `(number, [significance = 1])`. */
  function precise(name: keyof typeof MULTIPLE_RULES): Builtin<T, unknown> {
    return {
      unary: value => multiple(name, value, one),
      binary: (value, significance) => multiple(name, value, significance),
    };
  }

  /** EVEN and ODD: away from zero to the next integer of that parity. */
  function parity(odd: boolean): Builtin<T, unknown> {
    return {
      unary: value => {
        let magnitude = ops.quotient(abs(value), one, 'ceiling');
        if ((magnitude % 2n === 1n) !== odd) magnitude += 1n;
        return ops.integer(ops.sign(value) < 0 ? -magnitude : magnitude);
      },
    };
  }

  function nonZero(name: string, divisor: T): void {
    if (ops.sign(divisor) === 0) throw new ExcelError('#DIV/0!', `${name} divides by zero`);
  }

  const arrays = arrayMathTrig({ ...ops, zero });

  return {
    ABS: { unary: abs },
    SIGN: { unary: value => ops.integer(BigInt(ops.sign(value))) },
    INT: { unary: value => ops.integer(ops.quotient(value, one, 'floor')) },
    TRUNC: {
      unary: value => ops.integer(whole(value)),
      binary: (value, digits, env) => ops.places(value, digitsOf(digits, env), 'down'),
    },
    ROUND: rounding('halfUp'),
    ROUNDUP: rounding('up'),
    ROUNDDOWN: rounding('down'),
    MROUND: { binary: (value, step) => multiple('MROUND', value, step) },
    CEILING: { binary: (value, significance) => multiple('CEILING', value, significance) },
    FLOOR: { binary: (value, significance) => multiple('FLOOR', value, significance) },
    'CEILING.MATH': withMode('CEILING.MATH'),
    'FLOOR.MATH': withMode('FLOOR.MATH'),
    'CEILING.PRECISE': precise('CEILING.PRECISE'),
    'ISO.CEILING': precise('ISO.CEILING'),
    'FLOOR.PRECISE': precise('FLOOR.PRECISE'),
    EVEN: parity(false),
    ODD: parity(true),
    // n - d·INT(n/d): the result takes the divisor's sign.
    MOD: {
      binary: (n, d) => {
        nonZero('MOD', d);
        return ops.minus(n, ops.times(d, ops.integer(ops.quotient(n, d, 'floor'))));
      },
    },
    QUOTIENT: {
      binary: (n, d) => {
        nonZero('QUOTIENT', d);
        return ops.integer(ops.quotient(n, d, 'down'));
      },
    },
    FACT: { unary: (n, env) => ops.integer(fact(whole(n), budget(env))) },
    FACTDOUBLE: { unary: (n, env) => ops.integer(factDouble(whole(n), budget(env))) },
    COMBIN: { binary: (n, k, env) => ops.integer(combin(whole(n), whole(k), budget(env))) },
    COMBINA: { binary: (n, k, env) => ops.integer(combina(whole(n), whole(k), budget(env))) },
    MULTINOMIAL: exactList('MULTINOMIAL', ops.isValue, {
      variadic: (args, env) => ops.integer(multinomial(args.map(value => whole(value)), budget(env))),
    }),
    GCD: exactList('GCD', ops.isValue, { variadic: args => ops.integer(gcdOf(args.map(value => whole(value)))) }),
    LCM: exactList('LCM', ops.isValue, {
      variadic: (args, env) => ops.integer(lcmOf(args.map(value => whole(value)), budget(env))),
    }),
    SUM: exactList('SUM', ops.isValue, {
      variadic: args => args.reduce((total, value) => ops.plus(total, value), zero),
    }),
    // Excel: PRODUCT of no numbers (only TRUE or FALSE inside arrays) is 0, not the empty product 1.
    PRODUCT: exactList('PRODUCT', ops.isValue, {
      variadic: args => (args.length === 0 ? zero : args.reduce((product, value) => ops.times(product, value), one)),
    }),
    SUMSQ: exactList('SUMSQ', ops.isValue, {
      variadic: args => args.reduce((total, value) => ops.plus(total, ops.times(value, value)), zero),
    }),
    SUMPRODUCT: { arrays: args => arrays.SUMPRODUCT(args) },
    SUMX2MY2: { arrays: args => arrays.SUMX2MY2(args) },
    SUMX2PY2: { arrays: args => arrays.SUMX2PY2(args) },
    SUMXMY2: { arrays: args => arrays.SUMXMY2(args) },
  } as const satisfies Partial<Record<MathTrigName, Builtin<T, unknown>>>;
}
