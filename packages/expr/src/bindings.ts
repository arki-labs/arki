/**
 * The implementation tables bound to languages, one map per domain. This module
 * is no public entry: `@arki/expr/excel/*` binds through it, and each domain
 * reads its own map at compile. Keyed by the bound language, so a table lives as
 * long as its language.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';

import type { DecimalContext } from './decimal.js';
import type { Builtin } from './exact.js';
import type { FloatFunction } from './float.js';
import type { BoundLanguage, Language } from './language.js';
import { boundCopy } from './language.js';

/** Throws when the language rejects a power its domain would compute (Excel: `0^0` is #NUM!). */
export type PowerCheck<T> = (base: T, exponent: T) => void;

/** The implementations a language carries for one domain. A missing function is `not-in-domain`. */
export type Binding<Fn, T> = {
  readonly functions: ReadonlyMap<string, Fn>;
  readonly constants: ReadonlyMap<string, T>;
  readonly checkPower: PowerCheck<T> | undefined;
};

/** What a bind function takes: implementations keyed by the language's own names. */
type Table<Functions, T, C extends string> = {
  readonly functions: Functions;
  readonly constants: Readonly<Record<C, T>>;
  readonly checkPower?: PowerCheck<T>;
};

type DecimalSettings = Required<DecimalContext>;

export const floatBindings = new WeakMap<object, Binding<FloatFunction, number>>();
export const decimalBindings = new WeakMap<object, Binding<Builtin<Decimal, DecimalSettings>, Decimal>>();
export const rationalBindings = new WeakMap<object, Binding<Builtin<Rational, undefined>, Rational>>();

function bind<Fn, T, F extends string, C extends string, const D extends string>(
  bindings: WeakMap<object, Binding<Fn, T>>,
  domain: D,
  language: Language<F, C>,
  table: Table<Readonly<Partial<Record<F, Fn>>>, T, C>,
): BoundLanguage<F, C, D> {
  const bound = boundCopy(language, domain);
  const functions = new Map<string, Fn>();
  for (const [name, implementation] of Object.entries<Fn | undefined>(table.functions)) {
    if (implementation !== undefined) functions.set(name, implementation);
  }
  const constants = new Map<string, T>(Object.entries<T>(table.constants));
  bindings.set(bound, Object.freeze({ functions, constants, checkPower: table.checkPower }));
  return bound;
}

/** Binds float implementations for every function of `language`. */
export function bindFloat<F extends string, C extends string>(
  language: Language<F, C>,
  table: Table<Readonly<Record<F, FloatFunction>>, number, C>,
): BoundLanguage<F, C, 'float'> {
  return bind(floatBindings, 'float', language, table);
}

/** Binds Decimal implementations to `language`; a function the table leaves out is `not-in-domain`. */
export function bindDecimal<F extends string, C extends string>(
  language: Language<F, C>,
  table: Table<Readonly<Partial<Record<F, Builtin<Decimal, DecimalSettings>>>>, Decimal, C>,
): BoundLanguage<F, C, 'decimal'> {
  return bind(decimalBindings, 'decimal', language, table);
}

/** Binds Rational implementations to `language`; a function the table leaves out is `not-in-domain`. */
export function bindRational<F extends string, C extends string>(
  language: Language<F, C>,
  table: Table<Readonly<Partial<Record<F, Builtin<Rational, undefined>>>>, Rational, C>,
): BoundLanguage<F, C, 'rational'> {
  return bind(rationalBindings, 'rational', language, table);
}
