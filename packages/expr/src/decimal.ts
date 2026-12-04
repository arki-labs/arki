/**
 * `@arki/expr/decimal`: the Decimal domain (RFC §8). Values are `Decimal`s
 * from `@arki/math/decimal`; literals are read from their text, so `0.1` is
 * exactly one tenth.
 *
 * Exact or rounded where you said: `+ - *` and integer powers never round.
 * `/` is exact when the quotient terminates; otherwise it rounds to
 * `{ scale, rounding }`. Functions (`sqrt cbrt nthRoot exp ln log log10
 * log2`, non-integer powers) and the constants `pi`, `e` give their
 * correctly rounded value at `scale`. The default rounding is
 * `'unnecessary'`, so a step that would round throws
 * `RoundingNecessaryError` — the same default as `Decimal#dividedBy`.
 * Trigonometry has no exact result and is a compile-time `not-in-domain`.
 */
import { attempt } from '@arki/failure';
import type { Decimal, DecimalInput, RoundingMode } from '@arki/math/decimal';
import { decimal, isDecimal } from '@arki/math/decimal';
import { E, exp, ln, log2, log10, nthRoot, PI } from '@arki/math/decimal-math';
import { DivisionByZeroError, InvalidArgumentError } from '@arki/math/errors';
import { gcd } from '@arki/math/integer';
import { isRoundingMode } from '@arki/math/rounding';

import type { ArrayFunction } from './arrays.js';
import type { Context, DecimalEnv } from './decimal-builtins.js';
import { decimalBindings } from './bindings.js';
import { atScale, irrational, logarithm, logIsExact, onlyTwosAndFives, power } from './decimal-builtins.js';
import { evaluationFailure } from './errors.js';
import type { Equation, Expr } from './ast.js';
import type { Builtin, CallOptions, Domain, ExactEquation, ExactFunction, HostTables, Scientific } from './exact.js';
import type { Language } from './language.js';
import type { ExactLimits, Limits } from './limits.js';
import type { Syntax } from './syntax.js';
import { compileEquationExact, compileExact, evaluateExact, factorialOf, LARGE, powersEqual } from './exact.js';

export type { Decimal, DecimalInput, RoundingMode } from '@arki/math/decimal';
export type { Reading } from './bind.js';
export type { CallOptions, Detailed } from './exact.js';
export type { AbortSignalLike } from './float.js';
export type { ExactLimits } from './limits.js';

/** Where an inexact step rounds to. */
export type DecimalContext = {
  /** Fraction digits of a rounded quotient and of every function result. Default 20. */
  readonly scale?: number;
  /** How a step that cannot be exact rounds. Default `'unnecessary'`: such a step throws `RoundingNecessaryError`. */
  readonly rounding?: RoundingMode;
};

/** A host function in this domain: Decimals in, a Decimal out. */
export type DecimalFunction = (...args: Decimal[]) => Decimal;

/** Values for the declared variables: anything `decimal()` accepts. Extra keys are ignored. */
export type Scope<V extends string = string> = Readonly<Record<V, DecimalInput>>;

export type CompiledFunction<V extends string = string> = ExactFunction<Decimal, DecimalInput, V>;
export type CompiledEquation<V extends string = string> = ExactEquation<Decimal, DecimalInput, V>;

export type CompileOptions<L extends Language = Scientific, V extends string = string> = DecimalContext & {
  /** The language the expression was parsed with. Default `scientific`. */
  readonly language?: L;
  /** The variables, in slot order. Any other name must be a constant or split into declared letters. */
  readonly variables?: readonly V[];
  readonly limits?: ExactLimits;
} & HostTables<L, DecimalFunction | ArrayFunction<Decimal>, DecimalInput, 'decimal'>;

export type EvaluateOptions<L extends Language = Scientific> = DecimalContext &
  CallOptions & {
    readonly language?: L;
    readonly syntax?: Syntax;
    /** Parse budgets plus the compile budgets. */
    readonly limits?: Limits & ExactLimits;
  } & HostTables<L, DecimalFunction | ArrayFunction<Decimal>, DecimalInput, 'decimal'>;

const DEFAULT_SCALE = 20;

function contextOf(options: DecimalContext | undefined): Context {
  const scale: unknown = options?.scale ?? DEFAULT_SCALE;
  const rounding: unknown = options?.rounding ?? 'unnecessary';
  if (typeof scale !== 'number' || !Number.isSafeInteger(scale) || scale < 0 || scale > 10_000) {
    throw new InvalidArgumentError(`options.scale must be an integer from 0 to 10000, got ${String(scale)}`);
  }
  if (!isRoundingMode(rounding))
    throw new InvalidArgumentError(`options.rounding is not a rounding mode: ${String(rounding)}`);
  return { scale, rounding };
}

function divide(a: Decimal, b: Decimal, env: DecimalEnv): Decimal {
  if (b.isZero()) throw new DivisionByZeroError(`Division by zero: ${a.toString()} / 0`);
  // a/b = (ca·10^sb) / (cb·10^sa): it terminates when cb / gcd(ca, cb) has no prime factor but 2 and 5.
  if (onlyTwosAndFives(b.coefficient / gcd(a.coefficient, b.coefficient))) return a.dividedBy(b);
  env.exact = false;
  return a.dividedBy(b, env.settings);
}

function root(x: Decimal, n: number, env: DecimalEnv): Decimal {
  return atScale(
    env,
    context => nthRoot(x, n, context),
    result => powersEqual(result.toRational(), BigInt(n), x.toRational(), 1n),
  );
}

function degree(n: Decimal): number {
  const value = n.isInteger() && n.isPositive() ? Number(n.toBigInt()) : 0;
  if (Number.isSafeInteger(value) && value > 0) return value;
  throw new InvalidArgumentError(`nthRoot needs a positive integer degree, got ${n.toString()}`);
}

/** Floored modulo, as in float: the result has the sign of the divisor. */
function mod(a: Decimal, b: Decimal): Decimal {
  if (b.isZero()) throw new DivisionByZeroError(`mod(${a.toString()}, 0) divides by zero`);
  const r = a.mod(b);
  return !r.isZero() && r.isNegative() !== b.isNegative() ? r.plus(b) : r;
}

function factorial(x: Decimal, env: DecimalEnv): Decimal {
  if (!x.isInteger()) {
    throw new InvalidArgumentError(
      `factorial(${x.toString()}) needs an integer: the decimal domain has no gamma function`,
    );
  }
  return decimal(factorialOf(x.toBigInt(), env.digits, x.toString()));
}

/** A function computed at `scale`; `isExact(x, result)` decides whether the result is the exact value. */
function scaled(
  compute: (x: Decimal, context: Context) => Decimal,
  isExact: (x: Decimal, result: Decimal) => boolean,
): Builtin<Decimal, Context>['unary'] {
  return (x, env) =>
    atScale(
      env,
      context => compute(x, context),
      result => isExact(x, result),
    );
}

const sqrt = (x: Decimal, env: DecimalEnv): Decimal => root(x, 2, env);
const naturalLog = scaled(ln, x => x.eq(1));

const FUNCTIONS = new Map<string, Builtin<Decimal, Context>>([
  ['sqrt', { unary: sqrt }],
  ['cbrt', { unary: (x, env) => root(x, 3, env) }],
  ['nthRoot', { unary: sqrt, binary: (x, n, env) => root(x, degree(n), env) }],
  ['exp', { unary: scaled(exp, x => x.isZero()) }],
  ['ln', { unary: naturalLog }],
  ['log', { unary: naturalLog, binary: logarithm }],
  ['log10', { unary: scaled(log10, (x, result) => logIsExact(x, decimal(10), result)) }],
  ['log2', { unary: scaled(log2, (x, result) => logIsExact(x, decimal(2), result)) }],
  ['pow', { binary: power }],
  ['abs', { unary: x => x.abs() }],
  ['sign', { unary: x => decimal(x.sign()) }],
  ['ceil', { unary: x => x.toScale(0, 'ceiling') }],
  ['floor', { unary: x => x.toScale(0, 'floor') }],
  // Half away from zero, as calculators (and the float domain) round.
  ['round', { unary: x => x.toScale(0, 'halfUp') }],
  ['fix', { unary: x => x.toScale(0, 'down') }],
  ['factorial', { unary: factorial }],
  ['mod', { binary: mod }],
]);

const DOMAIN: Domain<Decimal, Context> = {
  name: 'decimal',
  literal: raw => decimal(raw),
  input: value =>
    isDecimal(value) || typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint'
      ? decimal(value)
      : undefined,
  is: isDecimal,
  large: value => value.scale > 100 || (value.coefficient < 0n ? -value.coefficient : value.coefficient) >= LARGE,
  negate: a => a.negated(),
  ops: {
    '+': (a, b) => a.plus(b),
    '-': (a, b) => a.minus(b),
    '*': (a, b) => a.times(b),
    '/': divide,
    '^': power,
  },
  functions: FUNCTIONS,
  constants: new Map([
    ['pi', irrational('pi', PI)],
    ['e', irrational('e', E)],
  ]),
  bindings: decimalBindings,
};

/**
 * Compiles an expression to a function of its declared variables, on
 * Decimals. Throws `ParseError` (`unknown-name`, `name-conflict`,
 * `not-in-domain` for trigonometry and `i`, `arity`) and `ExprLimitError`
 * here, before any evaluation. Constant subtrees are folded.
 *
 * ```ts
 * const price = compile(parse('base * (1 + rate)'), { variables: ['base', 'rate'], scale: 2, rounding: 'halfEven' });
 * price({ base: '19.99', rate: '0.19' }).toString(); // '23.7881' — multiplication never rounds
 * ```
 */
export function compile<const V extends string = never, L extends Language = Scientific>(
  expr: Expr,
  options?: CompileOptions<L, V>,
): CompiledFunction<V> {
  return compileExact(DOMAIN, contextOf(options), expr, [...(options?.variables ?? [])], options ?? {});
}

/** Compiles both sides of `lhs = rhs` and their difference, on one set of slots. */
export function compileEquation<const V extends string = never, L extends Language = Scientific>(
  equation: Equation,
  options?: CompileOptions<L, V>,
): CompiledEquation<V> {
  return compileEquationExact(DOMAIN, contextOf(options), equation, [...(options?.variables ?? [])], options ?? {});
}

/** Parses, compiles and evaluates an expression with no variables: `evaluate('0.1 + 0.2')` is `0.3`. Reads outside text, so it returns the value or a failure from `EVALUATE_FAILURES` (`expr.invalid_text`, `expr.over_budget`, `expr.no_value`, each with the thrown error as `cause`) and never throws for bad text. */
export function evaluate<L extends Language = Scientific>(text: string, options?: EvaluateOptions<L>) {
  return attempt(() => evaluateExact(DOMAIN, contextOf(options), text, options ?? {}), evaluationFailure);
}
