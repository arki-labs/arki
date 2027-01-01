/**
 * `Decimal` and `Rational` live in one file because each converts to the
 * other (`toRational()` / `toDecimal()`); two modules importing each other
 * would create a load-order cycle. The public entry points are
 * `../decimal.ts` and `../rational.ts`.
 */

import type { RoundingMode } from '../rounding.js';
import type { ScaleOptions } from './fraction.js';
import type { DecimalParts } from './parse.js';
import {
  DivisionByZeroError,
  InvalidArgumentError,
  MATH_TYPE_ERROR_CODES,
  MathTypeError,
  NumberFormatError,
  NumericRangeError,
  ResourceLimitError,
  RoundingNecessaryError,
} from '../errors.js';
import { abs, digitCount, divideRounded, floorDiv, gcd, multiplyChecked, pow10, sign, timesPow10 } from './bigint.js';
import { assertScale, fractionToDecimalParts } from './fraction.js';
import { assertDigitLimit, assertIntermediateDigits, MAX_DIGITS, MAX_SCALE } from './limits.js';
import { decimalParts, partsFromBigInt, partsFromNumber } from './parse.js';

export type { ScaleOptions } from './fraction.js';

export type DecimalInput = Decimal | string | number | bigint;
export type RationalInput = Rational | DecimalInput;
export type IntegerInput = string | number | bigint;

const BRAND = Symbol('arki.math.exact');

/** Coefficients in this range print through `Number` in `toString`. */
const MAX_SAFE_COEFFICIENT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_COEFFICIENT = -MAX_SAFE_COEFFICIENT;

function refuseCoercion(typeName: string): never {
  throw new MathTypeError(
    MATH_TYPE_ERROR_CODES.coercion,
    `A ${typeName} cannot be used as a number. Call .toNumber() for a float, or use .plus()/.times()/... for exact arithmetic`,
  );
}

/** `10^MAX_DIGITS` and its negation: a value at or past them has more than `MAX_DIGITS` digits. */
const DIGIT_LIMIT = 10n ** BigInt(MAX_DIGITS);
const NEGATIVE_DIGIT_LIMIT = -DIGIT_LIMIT;

/**
 * Every Decimal has at most `MAX_DIGITS` coefficient digits (integer digits + scale), so
 * each one parses back from its own `toString()`. Parsing caps inputs; every result that
 * can grow (sum, product, quotient, power, rescale) is checked here. Without it
 * `x = x.times(x)` doubles the digits every step and runs for seconds before the engine's
 * BigInt limit throws a `RangeError`. One comparison, constant time for ordinary values.
 */
function assertResultDigits(value: bigint, what: string): bigint {
  if (value >= DIGIT_LIMIT || value <= NEGATIVE_DIGIT_LIMIT) {
    throw new ResourceLimitError(`${what} would have more than ${MAX_DIGITS} digits`);
  }
  return value;
}

/** log10 of a magnitude above 1, from its leading 17 digits: plenty to size a power. */
function log10OfMagnitude(magnitude: bigint): number {
  const text = magnitude.toString();
  const lead = text.slice(0, 17);
  return Math.log10(Number(lead)) + (text.length - lead.length);
}

/**
 * `base^exponent` (exponent ≥ 1) within `MAX_DIGITS`. Refused up front when the log10
 * estimate says the result surely has too many digits; the 1e-9 slack absorbs float
 * error, and the exact check settles the edge (10^9999 fits, 10^10000 does not).
 * Bases 0, 1 and -1 are exact at any exponent.
 */
function powerWithinLimit(base: bigint, exponent: number, what: string): bigint {
  const magnitude = abs(base);
  if (magnitude <= 1n) return base < 0n && exponent % 2 === 0 ? 1n : base;
  if (Math.floor(exponent * log10OfMagnitude(magnitude) - 1e-9) + 1 > MAX_DIGITS) {
    throw new ResourceLimitError(`${what} would have more than ${MAX_DIGITS} digits`);
  }
  return assertResultDigits(base ** BigInt(exponent), what);
}

function assertSafeExponent(exponent: number): void {
  if (!Number.isSafeInteger(exponent)) {
    throw new InvalidArgumentError(`Exponent must be a safe integer, got ${exponent}`);
  }
}

function toDecimalParts(value: DecimalInput): DecimalParts {
  if (value instanceof Decimal) return { coefficient: value.coefficient, scale: value.scale };
  switch (typeof value) {
    case 'string': {
      return decimalParts(value);
    }
    case 'number': {
      return partsFromNumber(value);
    }
    case 'bigint': {
      return partsFromBigInt(value);
    }
    default: {
      throw new MathTypeError(MATH_TYPE_ERROR_CODES.argumentType, `Cannot build a Decimal from ${typeof value}`);
    }
  }
}

function toBigIntInput(value: IntegerInput, what: string): bigint {
  switch (typeof value) {
    case 'bigint': {
      assertDigitLimit(digitCount(value), what);
      return value;
    }
    case 'number': {
      if (!Number.isSafeInteger(value)) {
        throw new NumericRangeError(`${what} must be a safe integer, got ${value}`);
      }
      return BigInt(value);
    }
    case 'string': {
      if (!/^[+-]?\d+$/.test(value)) throw new NumberFormatError(`"${value}" is not an integer`);
      if (value.length > MAX_DIGITS) throw new ResourceLimitError(`${what} exceeds ${MAX_DIGITS} digits`);
      return BigInt(value);
    }
    default: {
      throw new MathTypeError(MATH_TYPE_ERROR_CODES.argumentType, `${what} must be a string, number or bigint`);
    }
  }
}

// ---------------------------------------------------------------------------
// Decimal
// ---------------------------------------------------------------------------

/**
 * An exact finite decimal: `coefficient × 10^-scale`. The scale is retained,
 * so `'1.10'` stays `1.10` and `'1.10' × 3` is `3.30` — what a
 * person expects from money and measurements. Equality is numeric:
 * `decimal('1.0').eq('1.00')` is `true`.
 *
 * Immutable: methods never modify their operands and the fields are `readonly`.
 * Instances are not frozen — `Object.freeze` per result cost 5–7× in hot loops,
 * and no peer library (decimal.js, big.js, fraction.js, complex.js) freezes —
 * but the shared constants arithmetic can return are frozen.
 */
export class Decimal {
  readonly coefficient: bigint;
  readonly scale: number;

  private constructor(coefficient: bigint, scale: number, brand: typeof BRAND) {
    if (brand !== BRAND)
      throw new MathTypeError(MATH_TYPE_ERROR_CODES.privateConstructor, 'Use decimal(value) instead of new Decimal()');
    this.coefficient = coefficient;
    this.scale = scale;
  }

  /** @internal */
  static fromParts(parts: DecimalParts): Decimal {
    return new Decimal(parts.coefficient, parts.scale, BRAND);
  }

  static from(value: DecimalInput): Decimal {
    return value instanceof Decimal ? value : Decimal.fromParts(toDecimalParts(value));
  }

  /** Exact sum; accumulates one coefficient instead of allocating a Decimal per element. */
  static sum(values: Iterable<DecimalInput>): Decimal {
    let coefficient = 0n;
    let scale = 0;
    for (const value of values) {
      const d = Decimal.from(value);
      if (d.scale > scale) {
        coefficient = timesPow10(coefficient, d.scale - scale, 'The sum');
        scale = d.scale;
      }
      coefficient += d.scale === scale ? d.coefficient : timesPow10(d.coefficient, scale - d.scale, 'The sum');
    }
    return new Decimal(assertResultDigits(coefficient, 'The sum'), scale, BRAND);
  }

  /** Comparator for sorting: `prices.sort(Decimal.compare)`. */
  static compare(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
    return Decimal.from(a).compareTo(b);
  }

  static max(first: DecimalInput, ...rest: DecimalInput[]): Decimal {
    let best = Decimal.from(first);
    for (const value of rest) if (Decimal.from(value).gt(best)) best = Decimal.from(value);
    return best;
  }

  static min(first: DecimalInput, ...rest: DecimalInput[]): Decimal {
    let best = Decimal.from(first);
    for (const value of rest) if (Decimal.from(value).lt(best)) best = Decimal.from(value);
    return best;
  }

  // Arithmetic -------------------------------------------------------------

  plus(other: DecimalInput): Decimal {
    const [a, b, scale] = align(this, Decimal.from(other));
    return new Decimal(assertResultDigits(a + b, 'The sum'), scale, BRAND);
  }

  minus(other: DecimalInput): Decimal {
    const [a, b, scale] = align(this, Decimal.from(other));
    return new Decimal(assertResultDigits(a - b, 'The difference'), scale, BRAND);
  }

  times(other: DecimalInput): Decimal {
    const that = Decimal.from(other);
    const scale = this.scale + that.scale;
    if (scale > MAX_SCALE) {
      throw new ResourceLimitError(`The product would have ${scale} fraction digits; the limit is ${MAX_SCALE}`);
    }
    return new Decimal(
      assertResultDigits(multiplyChecked(this.coefficient, that.coefficient, 'The product'), 'The product'),
      scale,
      BRAND,
    );
  }

  /**
   * Exact when the result terminates (`1 ÷ 8 = 0.125`). When it does not
   * (`1 ÷ 3`), throws `RoundingNecessaryError` unless you say how to round:
   * `dividedBy(3, { scale: 4, rounding: 'halfEven' })`.
   */
  dividedBy(other: DecimalInput, options?: ScaleOptions): Decimal {
    const that = Decimal.from(other);
    const parts = fractionToDecimalParts(
      timesPow10(this.coefficient, that.scale, 'The quotient'),
      timesPow10(that.coefficient, this.scale, 'The quotient'),
      options,
    );
    assertResultDigits(parts.coefficient, 'The quotient');
    return Decimal.fromParts(parts);
  }

  /** Remainder with the sign of the dividend, like JavaScript's `%`. */
  mod(other: DecimalInput): Decimal {
    const that = Decimal.from(other);
    if (that.isZero()) throw new DivisionByZeroError('Division by zero');
    const [a, b, scale] = align(this, that);
    return new Decimal(a % b, scale, BRAND);
  }

  /** Integer exponent. Negative exponents must terminate (`2^-2 = 0.25`) or they throw. */
  pow(exponent: number): Decimal {
    assertSafeExponent(exponent);
    if (exponent === 0) return ONE;
    if (exponent < 0) {
      if (this.isZero()) throw new DivisionByZeroError('Zero cannot be raised to a negative power');
      // x^-n = (1/x)^n: 1/x terminates exactly when x^-n does, and sizing the result
      // directly lets 0.5^-14000 (= 2^14000) through without building 0.5^14000 first.
      return ONE.dividedBy(this).pow(-exponent);
    }
    const scale = this.scale * exponent;
    if (scale > MAX_SCALE) {
      throw new ResourceLimitError(
        `${this.toString()} ^ ${exponent} would have ${scale} fraction digits; the limit is ${MAX_SCALE}`,
      );
    }
    return new Decimal(powerWithinLimit(this.coefficient, exponent, `${this.toString()} ^ ${exponent}`), scale, BRAND);
  }

  abs(): Decimal {
    return this.coefficient < 0n ? this.negated() : this;
  }

  negated(): Decimal {
    return new Decimal(-this.coefficient, this.scale, BRAND);
  }

  // Scale ------------------------------------------------------------------

  /**
   * Changes the number of fraction digits. Adding digits is always exact;
   * dropping non-zero digits needs a rounding mode or it throws.
   */
  toScale(scale: number, rounding: RoundingMode = 'unnecessary'): Decimal {
    assertScale(scale);
    const diff = scale - this.scale;
    if (diff === 0) return this;
    if (diff > 0) {
      return new Decimal(
        assertResultDigits(timesPow10(this.coefficient, diff, 'The value'), 'The value'),
        scale,
        BRAND,
      );
    }
    return new Decimal(divideRounded(this.coefficient, pow10(-diff), rounding), scale, BRAND);
  }

  /** `toScale` with the display-friendly default: half-up. `round(2)` on `1.005` gives `1.01`. */
  round(places = 0, rounding: RoundingMode = 'halfUp'): Decimal {
    return this.toScale(places, rounding);
  }

  /**
   * Rounds to `digits` significant figures: `decimal('123456').roundToSignificant(2)` → `120000`,
   * `decimal('0.012345').roundToSignificant(3)` → `0.0123`. Fewer digits than that are left as is. Default half-up.
   */
  roundToSignificant(digits: number, rounding: RoundingMode = 'halfUp'): Decimal {
    if (!Number.isSafeInteger(digits) || digits < 1) {
      throw new InvalidArgumentError(`digits must be a positive integer, got ${digits}`);
    }
    const drop = digitCount(abs(this.coefficient)) - digits;
    if (this.coefficient === 0n || drop <= 0) return this;
    const rounded = divideRounded(this.coefficient, pow10(drop), rounding);
    // Rounding away the integer digits leaves trailing zeros: keep them as integer zeros, not a negative scale.
    return this.scale >= drop
      ? new Decimal(rounded, this.scale - drop, BRAND)
      : new Decimal(
          assertResultDigits(timesPow10(rounded, drop - this.scale, 'The rounded value'), 'The rounded value'),
          0,
          BRAND,
        );
  }

  /** Rounds to the nearest multiple of `step`: `decimal('1.23').roundTo('0.05')` → `1.25`. Default half-up. */
  roundTo(step: DecimalInput, rounding: RoundingMode = 'halfUp'): Decimal {
    const unit = Decimal.from(step);
    if (!unit.isPositive()) throw new InvalidArgumentError(`roundTo needs a positive step, got ${unit.toString()}`);
    return this.dividedBy(unit, { scale: 0, rounding }).times(unit);
  }

  /** Drops trailing zeros: `1.500` → `1.5`, `2.00` → `2`. */
  trim(): Decimal {
    let { coefficient, scale } = this;
    while (scale > 0 && coefficient % 10n === 0n) {
      coefficient /= 10n;
      scale--;
    }
    return scale === this.scale ? this : new Decimal(coefficient, scale, BRAND);
  }

  // Comparison -------------------------------------------------------------

  compareTo(other: DecimalInput): -1 | 0 | 1 {
    const [a, b] = align(this, Decimal.from(other));
    return a < b ? -1 : a > b ? 1 : 0;
  }

  eq(other: DecimalInput): boolean {
    return this.compareTo(other) === 0;
  }

  lt(other: DecimalInput): boolean {
    return this.compareTo(other) < 0;
  }

  lte(other: DecimalInput): boolean {
    return this.compareTo(other) <= 0;
  }

  gt(other: DecimalInput): boolean {
    return this.compareTo(other) > 0;
  }

  gte(other: DecimalInput): boolean {
    return this.compareTo(other) >= 0;
  }

  isZero(): boolean {
    return this.coefficient === 0n;
  }

  isPositive(): boolean {
    return this.coefficient > 0n;
  }

  isNegative(): boolean {
    return this.coefficient < 0n;
  }

  isInteger(): boolean {
    return this.scale === 0 || this.coefficient % pow10(this.scale) === 0n;
  }

  sign(): -1 | 0 | 1 {
    return sign(this.coefficient);
  }

  // Conversion -------------------------------------------------------------

  /** Plain notation, never exponent form: `'0.000001'`, `'-12.30'`. */
  toString(): string {
    const { coefficient, scale } = this;
    let negative: boolean;
    let digits: string;
    if (coefficient >= MIN_SAFE_COEFFICIENT && coefficient <= MAX_SAFE_COEFFICIENT) {
      // Exact as a number, and engines print a number faster than a bigint.
      const value = Number(coefficient);
      negative = value < 0;
      digits = String(negative ? -value : value);
    } else {
      negative = coefficient < 0n;
      digits = (negative ? -coefficient : coefficient).toString();
    }
    const sign = negative ? '-' : '';
    if (scale === 0) return sign + digits;
    const point = digits.length - scale;
    if (point > 0) return sign + digits.slice(0, point) + '.' + digits.slice(point);
    return sign + '0.' + '0'.repeat(-point) + digits;
  }

  /** Like `Number.prototype.toFixed`, but on the exact value and with a chosen rounding mode. */
  toFixed(places: number, rounding: RoundingMode = 'halfUp'): string {
    return this.toScale(places, rounding).toString();
  }

  /** The nearest double. Throws if that would overflow or collapse a non-zero value to zero. */
  toNumber(): number {
    const result = Number(this.toString());
    if (!Number.isFinite(result)) throw new NumericRangeError(`${this.toString()} overflows a JS number`);
    if (result === 0 && !this.isZero()) {
      throw new NumericRangeError(`${this.toString()} underflows to zero as a JS number`);
    }
    return result === 0 ? 0 : result;
  }

  /** Requires an integral value; round first if needed. */
  toBigInt(): bigint {
    if (!this.isInteger()) {
      throw new RoundingNecessaryError(
        `${this.toString()} is not an integer; round it first, e.g. .toScale(0, 'halfEven')`,
      );
    }
    return this.coefficient / pow10(this.scale);
  }

  toRational(): Rational {
    return Rational.fromParts(this.coefficient, pow10(this.scale));
  }

  toJSON(): string {
    return this.toString();
  }

  /** Console display in Node and Bun: `Decimal(1.5)`. */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `Decimal(${this.toString()})`;
  }

  /** Console display in Deno. */
  [Symbol.for('Deno.customInspect')](): string {
    return `Decimal(${this.toString()})`;
  }

  /** Throws. A `Decimal` never silently becomes a float. */
  valueOf(): never {
    return refuseCoercion('Decimal');
  }

  [Symbol.toPrimitive](hint: 'string' | 'number' | 'default'): string {
    return hint === 'string' ? this.toString() : refuseCoercion('Decimal');
  }

  readonly [Symbol.toStringTag] = 'Decimal';
}

function align(a: Decimal, b: Decimal): [bigint, bigint, number] {
  if (a.scale === b.scale) return [a.coefficient, b.coefficient, a.scale];
  if (a.scale > b.scale) return [a.coefficient, timesPow10(b.coefficient, a.scale - b.scale, 'The value'), a.scale];
  return [timesPow10(a.coefficient, b.scale - a.scale, 'The value'), b.coefficient, b.scale];
}

// Frozen: `pow(0)` returns it, and `pow(-n)` divides by it.
const ONE = Object.freeze(Decimal.fromParts({ coefficient: 1n, scale: 0 }));

export function decimal(value: DecimalInput): Decimal {
  return Decimal.from(value);
}

export function isDecimal(value: unknown): value is Decimal {
  return value instanceof Decimal;
}

// ---------------------------------------------------------------------------
// Rational
// ---------------------------------------------------------------------------

const RATIO_SYNTAX = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/;
const REPEATING_SYNTAX = /^([+-]?)(\d*)\.(\d*)\((\d+)\)$/;
const MIXED_SYNTAX = /^([+-]?)(\d+)\s+(\d+)\s*\/\s*(\d+)$/;

/** A mixed number: `7/2` is `{ whole: 3n, fraction: 1/2 }`. The fraction carries the sign of the value. */
export type MixedNumber = {
  whole: bigint;
  fraction: Rational;
};

/**
 * An exact fraction of two bigints, always reduced, denominator always
 * positive, zero always `0/1`. Where `Decimal` must throw (`1 ÷ 3`), a
 * `Rational` just keeps going.
 *
 * Immutable: methods never modify their operands and the fields are `readonly`.
 * Instances are not frozen — `Object.freeze` per result cost 5–7× in hot loops,
 * and no peer library (decimal.js, big.js, fraction.js, complex.js) freezes —
 * but the shared constants arithmetic can return are frozen.
 */
export class Rational {
  readonly numerator: bigint;
  readonly denominator: bigint;

  private constructor(numerator: bigint, denominator: bigint, brand: typeof BRAND) {
    if (brand !== BRAND)
      throw new MathTypeError(MATH_TYPE_ERROR_CODES.privateConstructor, 'Use ratio(value) instead of new Rational()');
    this.numerator = numerator;
    this.denominator = denominator;
  }

  /** Normalizes sign and reduces by the GCD. */
  static fromParts(numerator: bigint, denominator: bigint): Rational {
    if (denominator === 0n) throw new DivisionByZeroError('A ratio cannot have a zero denominator');
    if (denominator < 0n) {
      numerator = -numerator;
      denominator = -denominator;
    }
    const divisor = gcd(numerator, denominator);
    return new Rational(numerator / divisor, denominator / divisor, BRAND);
  }

  static from(value: RationalInput): Rational {
    if (value instanceof Rational) return value;
    if (value instanceof Decimal) return value.toRational();
    if (typeof value === 'string') return parseRational(value);
    const parts = toDecimalParts(value);
    return Rational.fromParts(parts.coefficient, pow10(parts.scale));
  }

  // Arithmetic -------------------------------------------------------------

  /** Knuth's addition: reduce through the denominators' GCD instead of the full product. */
  plus(other: RationalInput): Rational {
    const that = Rational.from(other);
    const g = gcd(this.denominator, that.denominator);
    if (g === 1n) {
      // Coprime denominators: the sum is already in lowest terms.
      return new Rational(
        assertResultDigits(
          multiplyChecked(this.numerator, that.denominator, 'The numerator') +
            multiplyChecked(that.numerator, this.denominator, 'The numerator'),
          'The numerator',
        ),
        assertResultDigits(multiplyChecked(this.denominator, that.denominator, 'The denominator'), 'The denominator'),
        BRAND,
      );
    }
    const numerator =
      multiplyChecked(this.numerator, that.denominator / g, 'The numerator') +
      multiplyChecked(that.numerator, this.denominator / g, 'The numerator');
    if (numerator === 0n) return RATIONAL_ZERO;
    const g2 = gcd(numerator, g);
    return new Rational(
      assertResultDigits(numerator / g2, 'The numerator'),
      assertResultDigits(
        multiplyChecked(this.denominator / g, that.denominator / g2, 'The denominator'),
        'The denominator',
      ),
      BRAND,
    );
  }

  minus(other: RationalInput): Rational {
    return this.plus(Rational.from(other).negated());
  }

  /** Cross-cancels before multiplying, so the products never carry common factors. */
  times(other: RationalInput): Rational {
    const that = Rational.from(other);
    if (this.numerator === 0n || that.numerator === 0n) return RATIONAL_ZERO;
    const g1 = gcd(this.numerator, that.denominator);
    const g2 = gcd(that.numerator, this.denominator);
    return new Rational(
      assertResultDigits(multiplyChecked(this.numerator / g1, that.numerator / g2, 'The numerator'), 'The numerator'),
      assertResultDigits(
        multiplyChecked(this.denominator / g2, that.denominator / g1, 'The denominator'),
        'The denominator',
      ),
      BRAND,
    );
  }

  /** Cross-cancels like `times`, so the result is reduced before its size is checked. */
  dividedBy(other: RationalInput): Rational {
    const that = Rational.from(other);
    if (that.isZero()) throw new DivisionByZeroError('Division by zero');
    if (this.numerator === 0n) return RATIONAL_ZERO;
    const g1 = gcd(this.numerator, that.numerator);
    const g2 = gcd(this.denominator, that.denominator);
    const numerator = multiplyChecked(this.numerator / g1, that.denominator / g2, 'The numerator');
    const denominator = multiplyChecked(this.denominator / g2, that.numerator / g1, 'The denominator');
    const flip = denominator < 0n ? -1n : 1n;
    return new Rational(
      assertResultDigits(flip * numerator, 'The numerator'),
      assertResultDigits(flip * denominator, 'The denominator'),
      BRAND,
    );
  }

  /** Integer exponent; negative exponents invert. */
  pow(exponent: number): Rational {
    assertSafeExponent(exponent);
    if (exponent === 0) return Rational.fromParts(1n, 1n);
    if (exponent < 0) return this.inverse().pow(-exponent);
    const what = `${this.toString()} ^ ${exponent}`;
    return new Rational(
      powerWithinLimit(this.numerator, exponent, `The numerator of ${what}`),
      powerWithinLimit(this.denominator, exponent, `The denominator of ${what}`),
      BRAND,
    );
  }

  /** The reciprocal: `2/3` → `3/2`. */
  inverse(): Rational {
    if (this.isZero()) throw new DivisionByZeroError('Zero has no reciprocal');
    return Rational.fromParts(this.denominator, this.numerator);
  }

  abs(): Rational {
    return this.numerator < 0n ? this.negated() : this;
  }

  negated(): Rational {
    return new Rational(-this.numerator, this.denominator, BRAND);
  }

  /**
   * The closest fraction whose denominator is at most `maxDenominator`
   * (continued-fraction search, like Python's `limit_denominator`):
   * `ratio('3.14159').approximate(1000)` → `355/113`.
   */
  approximate(maxDenominator: IntegerInput): Rational {
    const max = toBigIntInput(maxDenominator, 'maxDenominator');
    if (max < 1n) throw new InvalidArgumentError('maxDenominator must be at least 1');
    if (this.denominator <= max) return this;

    let [p0, q0, p1, q1] = [0n, 1n, 1n, 0n];
    let [n, d] = [this.numerator, this.denominator];
    for (;;) {
      const a = floorDiv(n, d);
      const q2 = q0 + a * q1;
      if (q2 > max) break;
      [p0, q0, p1, q1] = [p1, q1, p0 + a * p1, q2];
      [n, d] = [d, n - a * d];
    }
    const k = (max - q0) / q1;
    const first = Rational.fromParts(p0 + k * p1, q0 + k * q1);
    const second = Rational.fromParts(p1, q1);
    return second.minus(this).abs().lte(first.minus(this).abs()) ? second : first;
  }

  // Comparison -------------------------------------------------------------

  compareTo(other: RationalInput): -1 | 0 | 1 {
    const that = Rational.from(other);
    const left = multiplyChecked(this.numerator, that.denominator, 'The comparison');
    const right = multiplyChecked(that.numerator, this.denominator, 'The comparison');
    return left < right ? -1 : left > right ? 1 : 0;
  }

  eq(other: RationalInput): boolean {
    return this.compareTo(other) === 0;
  }

  lt(other: RationalInput): boolean {
    return this.compareTo(other) < 0;
  }

  lte(other: RationalInput): boolean {
    return this.compareTo(other) <= 0;
  }

  gt(other: RationalInput): boolean {
    return this.compareTo(other) > 0;
  }

  gte(other: RationalInput): boolean {
    return this.compareTo(other) >= 0;
  }

  isZero(): boolean {
    return this.numerator === 0n;
  }

  isPositive(): boolean {
    return this.numerator > 0n;
  }

  isNegative(): boolean {
    return this.numerator < 0n;
  }

  isInteger(): boolean {
    return this.denominator === 1n;
  }

  sign(): -1 | 0 | 1 {
    return sign(this.numerator);
  }

  // Conversion -------------------------------------------------------------

  /** Exact when the fraction terminates; otherwise needs `{ scale, rounding }` or it throws. */
  toDecimal(options?: ScaleOptions): Decimal {
    const parts = fractionToDecimalParts(this.numerator, this.denominator, options);
    assertResultDigits(parts.coefficient, 'The decimal');
    return Decimal.fromParts(parts);
  }

  /** `7/2` → `{ whole: 3n, fraction: 1/2 }`; `-7/2` → `{ whole: -3n, fraction: -1/2 }`. */
  toMixed(): MixedNumber {
    return {
      whole: this.numerator / this.denominator,
      fraction: Rational.fromParts(this.numerator % this.denominator, this.denominator),
    };
  }

  /**
   * The nearest double, ties to even, by rounding in binary (never through a
   * decimal string, which could round twice). Throws on overflow, or when a
   * non-zero value would underflow to zero.
   */
  toNumber(): number {
    if (this.numerator === 0n) return 0;
    const p = abs(this.numerator);
    const q = this.denominator;
    // Scale p/q so the integer quotient has 54 bits: 53 for the mantissa plus one to round with.
    let shift = 54 - (p.toString(2).length - q.toString(2).length);
    let scaledP: bigint;
    let scaledQ: bigint;
    let quotient: bigint;
    for (;;) {
      scaledP = shift >= 0 ? p << BigInt(shift) : p;
      scaledQ = shift >= 0 ? q : q << BigInt(-shift);
      quotient = scaledP / scaledQ;
      if (quotient >= 1n << 54n) shift--;
      else if (quotient < 1n << 53n) shift++;
      else break;
    }
    let mantissa = quotient >> 1n;
    const roundBit = (quotient & 1n) === 1n;
    const sticky = scaledP % scaledQ !== 0n;
    if (roundBit && (sticky || (mantissa & 1n) === 1n)) mantissa += 1n;
    // Scale in two steps so results in the subnormal range are reachable (they may carry one extra rounding).
    const exponent = 1 - shift;
    const magnitude =
      exponent < -1022 ? Number(mantissa) * 2 ** -1022 * 2 ** (exponent + 1022) : Number(mantissa) * 2 ** exponent;
    if (!Number.isFinite(magnitude)) throw new NumericRangeError(`${this.toString()} overflows a JS number`);
    if (magnitude === 0) throw new NumericRangeError(`${this.toString()} underflows to zero as a JS number`);
    return this.numerator < 0n ? -magnitude : magnitude;
  }

  /** Requires an integral value. */
  toBigInt(): bigint {
    if (!this.isInteger()) {
      throw new RoundingNecessaryError(
        `${this.toString()} is not an integer; convert with .toDecimal({ scale: 0, rounding }) first`,
      );
    }
    return this.numerator;
  }

  /** `'1/3'`, `'-7/2'`, or just `'4'` for integers. */
  toString(): string {
    return this.denominator === 1n ? `${this.numerator}` : `${this.numerator}/${this.denominator}`;
  }

  toJSON(): string {
    return this.toString();
  }

  /** Console display in Node and Bun: `Rational(1/3)`. */
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `Rational(${this.toString()})`;
  }

  /** Console display in Deno. */
  [Symbol.for('Deno.customInspect')](): string {
    return `Rational(${this.toString()})`;
  }

  /** Throws. A `Rational` never silently becomes a float. */
  valueOf(): never {
    return refuseCoercion('Rational');
  }

  [Symbol.toPrimitive](hint: 'string' | 'number' | 'default'): string {
    return hint === 'string' ? this.toString() : refuseCoercion('Rational');
  }

  readonly [Symbol.toStringTag] = 'Rational';
}

/** Accepts `'3/4'`, `'4 1/2'` (mixed), `'0.(3)'`, `'1.2(34)'` and any plain decimal string. */
function parseRational(input: string): Rational {
  const mixed = MIXED_SYNTAX.exec(input);
  if (mixed) {
    const [, signText, whole, numeratorText, denominatorText] = mixed;
    const denominator = toBigIntInput(denominatorText!, 'denominator');
    const numerator =
      multiplyChecked(toBigIntInput(whole!, 'whole part'), denominator, 'The mixed number') +
      toBigIntInput(numeratorText!, 'numerator');
    return Rational.fromParts(signText === '-' ? -numerator : numerator, denominator);
  }
  const ratioMatch = RATIO_SYNTAX.exec(input);
  if (ratioMatch) {
    return Rational.fromParts(toBigIntInput(ratioMatch[1]!, 'numerator'), toBigIntInput(ratioMatch[2]!, 'denominator'));
  }
  const repeating = REPEATING_SYNTAX.exec(input);
  if (repeating) {
    const [, signText, integerDigits, fractionDigits, repeatDigits] = repeating;
    // The numerator is fixed × period and the denominator is period × 10^fraction: size both before building either.
    const fixedLength = Math.max(integerDigits?.length ?? 0, 1) + (fractionDigits?.length ?? 0);
    assertIntermediateDigits(
      Math.max(fixedLength, fractionDigits?.length ?? 0) + repeatDigits!.length + 1,
      'The repeating decimal',
    );
    const fixed = BigInt((integerDigits || '0') + (fractionDigits ?? ''));
    const period = pow10(repeatDigits!.length) - 1n;
    const numerator = fixed * period + BigInt(repeatDigits!);
    const denominator = period * pow10(fractionDigits!.length);
    return Rational.fromParts(signText === '-' ? -numerator : numerator, denominator);
  }
  const parts = decimalParts(input);
  return Rational.fromParts(parts.coefficient, pow10(parts.scale));
}

export function ratio(value: RationalInput): Rational;
export function ratio(numerator: IntegerInput, denominator: IntegerInput): Rational;
export function ratio(first: RationalInput, second?: IntegerInput): Rational {
  if (second === undefined) return Rational.from(first);
  return Rational.fromParts(toBigIntInput(first as IntegerInput, 'numerator'), toBigIntInput(second, 'denominator'));
}

// Frozen: zero sums and products return it.
const RATIONAL_ZERO = Object.freeze(Rational.fromParts(0n, 1n));

export function isRational(value: unknown): value is Rational {
  return value instanceof Rational;
}
