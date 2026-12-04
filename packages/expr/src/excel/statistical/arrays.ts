/**
 * Argument shapes and error values of the statistical array functions, shared
 * by every domain so that a rule and its message are written once. Each
 * domain's table brings its own arithmetic.
 */
import { invariant } from '@arki/failure';

import type { ArrayArgument } from '../../arrays.js';
import { ExcelError } from '../errors.js';

/** Tells a domain's value from an array argument. */
export type IsValue<T> = (value: T | ArrayArgument<T>) => value is T;

/** The data a statistical function reads from an array argument: its shape and its values, row by row. */
export type Data<T> = Pick<ArrayArgument<T>, 'rows' | 'columns' | 'values'>;

/** The values of an array argument, row by row. A scalar is a 1×1 array, as Excel reads `LARGE(5, 1)`. */
export function arrayOf<T>(arg: T | ArrayArgument<T> | undefined, isValue: IsValue<T>): ArrayArgument<T> {
  invariant(arg !== undefined, 'the language checks the arity before the call');
  return isValue(arg) ? { rows: 1, columns: 1, values: [arg], logical: [false] } : arg;
}

/** An Excel error value a function can throw. */
type ErrorValue = ConstructorParameters<typeof ExcelError>[0];

/** Whether value `index` of the array was written TRUE or FALSE. */
function isLogical<T>(array: ArrayArgument<T>, index: number): boolean {
  return array.logical[index] === true;
}

/**
 * The numbers of a data array. Excel ignores TRUE and FALSE inside an array
 * argument (a typed scalar TRUE still counts as 1). Data left with no number
 * is the `empty` error: Excel's `#NUM!` for most functions.
 */
export function numbersOf<T>(
  arg: T | ArrayArgument<T> | undefined,
  isValue: IsValue<T>,
  name: string,
  empty: ErrorValue = '#NUM!',
): readonly T[] {
  const array = arrayOf(arg, isValue);
  const values = array.values.filter((_, index) => !isLogical(array, index));
  if (values.length === 0) {
    throw new ExcelError(empty, `${name} needs a number; TRUE and FALSE in an array are ignored`);
  }
  return values;
}

/**
 * Two arrays paired by position. They must hold one count of values (`#N/A`
 * otherwise); then a pair is dropped when either side was TRUE or FALSE, as
 * Excel drops a pair with a value that is not a number. `empty` is the error
 * when no pair is left, for a function whose page names one.
 */
export function pairsOf<T>(
  first: T | ArrayArgument<T> | undefined,
  second: T | ArrayArgument<T> | undefined,
  isValue: IsValue<T>,
  name: string,
  empty?: ErrorValue,
): [Data<T>, Data<T>] {
  const [a, b] = [arrayOf(first, isValue), arrayOf(second, isValue)];
  samePairs(a, b, name);
  const xs: T[] = [];
  const ys: T[] = [];
  for (const [index, x] of a.values.entries()) {
    const y = b.values[index];
    if (y === undefined || isLogical(a, index) || isLogical(b, index)) continue;
    xs.push(x);
    ys.push(y);
  }
  if (xs.length === 0 && empty !== undefined) {
    throw new ExcelError(empty, `${name} needs a pair of numbers; a pair with TRUE or FALSE is dropped`);
  }
  return [
    { rows: 1, columns: xs.length, values: xs },
    { rows: 1, columns: ys.length, values: ys },
  ];
}

/**
 * The (actual, expected) pairs of CHISQ.TEST, after its shape check: a pair
 * with TRUE or FALSE on either side is left out of the sum, and none left is
 * `#N/A`.
 */
export function chiSquarePairs<T>(actual: ArrayArgument<T>, expected: ArrayArgument<T>): [T, T][] {
  const kept: [T, T][] = [];
  for (const [index, a] of actual.values.entries()) {
    const e = expected.values[index];
    if (e !== undefined && !isLogical(actual, index) && !isLogical(expected, index)) kept.push([a, e]);
  }
  if (kept.length === 0) {
    throw new ExcelError('#N/A', 'CHISQ.TEST needs a pair of numbers; a pair with TRUE or FALSE is dropped');
  }
  return kept;
}

/** A scalar argument: the language passes an array only where the definition lists one. */
export function scalarOf<T>(arg: T | ArrayArgument<T> | undefined, isValue: IsValue<T>): T {
  invariant(arg !== undefined && isValue(arg), 'an array reached an argument that takes none');
  return arg;
}

/** Two data sets paired by position must hold one count of values: Excel's `#N/A` otherwise. */
export function samePairs<T>(first: Data<T>, second: Data<T>, name: string): void {
  const [a, b] = [first.values.length, second.values.length];
  if (a !== b) throw new ExcelError('#N/A', `${name} needs two arrays with one count of values, got ${a} and ${b}`);
}

/** Excel's `#NUM!` for an argument outside the range the function documents. */
export function outOfRange(name: string, needs: string, got: number | string): ExcelError {
  return new ExcelError('#NUM!', `${name} needs ${needs}, got ${got}`);
}

/** Excel's `#DIV/0!` for data with no spread, or too few values. */
export function noSpread(name: string, needs: string): ExcelError {
  return new ExcelError('#DIV/0!', `${name} needs ${needs}`);
}

/** PERCENTRANK and Z.TEST read a value inside the data; `#N/A` outside it. */
export function outsideData(name: string, x: number | string): ExcelError {
  return new ExcelError('#N/A', `${name} needs x from the smallest to the largest value, got ${x}`);
}

/** The degrees of freedom of CHISQ.TEST: `(r − 1)(c − 1)`, or one less than the count for one row or column. */
export function chiSquareFreedom<T>(actual: Data<T>, expected: Data<T>): number {
  if (actual.rows !== expected.rows || actual.columns !== expected.columns) {
    throw new ExcelError(
      '#N/A',
      `CHISQ.TEST needs two arrays of one shape, got ${actual.rows}×${actual.columns} and ${expected.rows}×${expected.columns}`,
    );
  }
  const { rows, columns } = actual;
  if (rows === 1 && columns === 1) throw new ExcelError('#N/A', 'CHISQ.TEST needs more than one value');
  return rows > 1 && columns > 1 ? (rows - 1) * (columns - 1) : rows * columns - 1;
}

/** Whether every value equals the first: no spread, whatever rounding a mean would add. */
export function allSame<T>(values: readonly T[], equal: (a: T, b: T) => boolean): boolean {
  const [first] = values;
  return first === undefined || values.every(value => equal(value, first));
}
