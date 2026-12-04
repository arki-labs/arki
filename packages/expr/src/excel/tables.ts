/**
 * The table shapes every Excel category fills. A category keeps its names in
 * `<category>/names.ts` and one table per domain next to them; the types tie
 * each table to those names, so a name is written once.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';

import type { DecimalContext } from '../decimal.js';
import type { Builtin } from '../exact.js';
import type { FloatFunction } from '../float.js';
import type { FunctionDefinition } from '../language.js';

/** A category's names: Excel's upper-case spelling, arity and step cost. */
export type ExcelNames = Readonly<Record<string, FunctionDefinition>>;

/** Float implements every name: IEEE double, as Excel computes. */
export type FloatTable<Names extends ExcelNames> = Readonly<Record<Extract<keyof Names, string>, FloatFunction>>;

/** Decimal implements the names with an exact or context-rounded meaning; the others are `not-in-domain`. */
export type DecimalTable<Names extends ExcelNames> = Readonly<
  Partial<Record<Extract<keyof Names, string>, Builtin<Decimal, Required<DecimalContext>>>>
>;

/** Rational implements the names with an exact meaning; the others are `not-in-domain`. */
export type RationalTable<Names extends ExcelNames> = Readonly<
  Partial<Record<Extract<keyof Names, string>, Builtin<Rational, undefined>>>
>;
