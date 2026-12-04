/**
 * `@arki/math`: the whole numeric toolkit from one import, except `linear-algebra`, whose short
 * names would clash. Prefer the subpaths so a bundle pays only for what it uses.
 */
export * from './errors.js';
export * from './rounding.js';
export * from './number.js';
export * from './integer.js';
export { Decimal, decimal, isDecimal } from './decimal.js';
export type { DecimalInput, ScaleOptions } from './decimal.js';
export * from './decimal-math.js';
export { Rational, ratio, isRational } from './rational.js';
export type { IntegerInput, MixedNumber, RationalInput } from './rational.js';
export * from './stats.js';
export * from './distributions.js';
export * from './special.js';
export * from './format.js';
export * from './parse.js';
export * from './random.js';
export * from './fluent.js';
export * from './words.js';
export * from './units.js';
export * from './finance.js';
export * from './geometry.js';
export * from './complex.js';
export * from './polynomial.js';
export * from './roots.js';
export * from './integrate.js';
export * from './differentiate.js';
