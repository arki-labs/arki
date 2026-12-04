/**
 * The table shapes every Excel category fills. A category keeps its names in
 * `<category>/names.ts` and one table per domain next to them; the types tie
 * each table to those names, so a name is written once.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';

import type { ArrayFunction } from '../arrays.js';
import type { DecimalContext } from '../decimal.js';
import type { Builtin } from '../exact.js';
import type { FloatFunction } from '../float.js';
import type { FunctionDefinition } from '../language.js';

/** A category's names: Excel's upper-case spelling, arity and step cost. */
export type ExcelNames = Readonly<Record<string, FunctionDefinition>>;

/** A name's float implementation: `{ arrays }` exactly when its definition declares `arrayArguments`. */
type FloatImplementationOf<Definition> = Definition extends { readonly arrayArguments: object }
  ? ArrayFunction<number>
  : FloatFunction;

/** Float implements every name: IEEE double, as Excel computes. */
export type FloatTable<Names extends ExcelNames> = {
  readonly [Name in Extract<keyof Names, string>]: FloatImplementationOf<Names[Name]>;
};

/** Decimal implements the names with an exact or context-rounded meaning; the others are `not-in-domain`. */
export type DecimalTable<Names extends ExcelNames> = Readonly<
  Partial<Record<Extract<keyof Names, string>, Builtin<Decimal, Required<DecimalContext>>>>
>;

/** Rational implements the names with an exact meaning; the others are `not-in-domain`. */
export type RationalTable<Names extends ExcelNames> = Readonly<
  Partial<Record<Extract<keyof Names, string>, Builtin<Rational, undefined>>>
>;
