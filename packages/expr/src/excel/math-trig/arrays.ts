/**
 * The math & trigonometry functions that take array constants, written once
 * for every domain: each domain lends its arithmetic. Excel's shape rules
 * live here:
 *
 * - SUMPRODUCT: every array has one shape (rows × columns), else #VALUE!.
 * - SUMX2MY2, SUMX2PY2, SUMXMY2: the two arrays hold as many values, else
 *   #N/A; values pair in reading order (row by row).
 * - MDETERM: a square array of at most 73 rows, else #VALUE!.
 *
 * TRUE and FALSE inside an array follow each function's documented rule:
 * SUMPRODUCT counts them as 0, the SUMX functions ignore their pair, IRR
 * and MIRR leave them out, and MDETERM, SERIESSUM and FVSCHEDULE take
 * numbers only (#VALUE!).
 *
 * A scalar where an array is taken is a 1×1 array, as Excel reads `SUMPRODUCT(5)`.
 */
import { invariant } from '@arki/failure';

import type { ArrayArgument } from '../../arrays.js';
import { ExcelError } from '../errors.js';
import { MAX_DETERMINANT_SIZE } from './names.js';

/** What a domain lends the array functions. */
export type ArrayOps<T> = {
  /** True for a plain value, false for an array constant. */
  readonly isValue: (arg: T | ArrayArgument<T>) => arg is T;
  readonly zero: T;
  readonly plus: (a: T, b: T) => T;
  readonly minus: (a: T, b: T) => T;
  readonly times: (a: T, b: T) => T;
};

/** The float domain's `isValue`. */
export function isNumber(arg: number | ArrayArgument<number>): arg is number {
  return typeof arg === 'number';
}

/** An argument where an array is taken: an array constant as written, a scalar as a 1×1 array. */
export function arrayOf<T>(
  arg: T | ArrayArgument<T> | undefined,
  isValue: (arg: T | ArrayArgument<T>) => arg is T,
): ArrayArgument<T> {
  invariant(arg !== undefined, 'an array argument is missing although the arity was checked');
  return isValue(arg) ? { rows: 1, columns: 1, values: [arg], logical: [false] } : arg;
}

/** An argument where no array is taken: the compiler only ever passes a value there. */
export function valueOf<T>(
  arg: T | ArrayArgument<T> | undefined,
  isValue: (arg: T | ArrayArgument<T>) => arg is T,
): T {
  invariant(arg !== undefined && isValue(arg), 'an argument that takes no array arrives as a value');
  return arg;
}

/** Whether value `index` of `array` was written TRUE or FALSE. */
export function isLogical<T>(array: ArrayArgument<T>, index: number): boolean {
  return array.logical[index] === true;
}

/** Whether value `index` of any of `arrays` was written TRUE or FALSE. */
function anyLogical<T>(arrays: readonly ArrayArgument<T>[], index: number): boolean {
  for (const array of arrays) if (isLogical(array, index)) return true;
  return false;
}

/** The values written as numbers: TRUE and FALSE are left out, as IRR and MIRR ignore them. */
export function numbersOf<T>(array: ArrayArgument<T>): readonly T[] {
  return array.values.filter((_, index) => !isLogical(array, index));
}

/** An array that must hold numbers only (MDETERM, SERIESSUM, FVSCHEDULE): TRUE or FALSE in it is #VALUE!. */
export function onlyNumbers<T>(name: string, array: ArrayArgument<T>): ArrayArgument<T> {
  if (array.logical.includes(true)) throw new ExcelError('#VALUE!', `${name} takes numbers only, not TRUE or FALSE`);
  return array;
}

/** MDETERM's array: square, numbers only and at most 73 rows, else #VALUE!. */
export function squareArray<T>(
  arg: T | ArrayArgument<T> | undefined,
  isValue: (arg: T | ArrayArgument<T>) => arg is T,
): ArrayArgument<T> {
  const array = onlyNumbers('MDETERM', arrayOf(arg, isValue));
  if (array.rows !== array.columns) {
    throw new ExcelError('#VALUE!', `MDETERM needs a square array, got ${array.rows} rows by ${array.columns} columns`);
  }
  if (array.rows > MAX_DETERMINANT_SIZE) {
    throw new ExcelError('#VALUE!', `MDETERM takes at most ${MAX_DETERMINANT_SIZE} rows, got ${array.rows}`);
  }
  return array;
}

/** The array functions of the category, in a domain with these operations. */
export function arrayMathTrig<T>(ops: ArrayOps<T>) {
  const square = (value: T): T => ops.times(value, value);

  /**
   * SUMX2MY2, SUMX2PY2 and SUMXMY2: `term(x, y)` summed over the values paired
   * in reading order. A pair with TRUE or FALSE on either side is ignored, as
   * Microsoft documents for logical values in an array.
   */
  function pairedSum(name: string, args: readonly (T | ArrayArgument<T>)[], term: (x: T, y: T) => T): T {
    const x = arrayOf(args[0], ops.isValue);
    const y = arrayOf(args[1], ops.isValue);
    if (x.values.length !== y.values.length) {
      throw new ExcelError(
        '#N/A',
        `${name} needs arrays with as many values, got ${x.values.length} and ${y.values.length}`,
      );
    }
    let total = ops.zero;
    for (const [index, value] of x.values.entries()) {
      if (isLogical(x, index) || isLogical(y, index)) continue;
      total = ops.plus(total, term(value, y.values[index] ?? ops.zero));
    }
    return total;
  }

  return {
    SUMPRODUCT: (args: readonly (T | ArrayArgument<T>)[]): T => {
      const [first, ...rest] = args.map(arg => arrayOf(arg, ops.isValue));
      invariant(first !== undefined, 'SUMPRODUCT takes at least one array (arity)');
      if (rest.some(array => array.rows !== first.rows || array.columns !== first.columns)) {
        throw new ExcelError('#VALUE!', 'SUMPRODUCT needs arrays of one shape');
      }
      let total = ops.zero;
      for (const [index, value] of first.values.entries()) {
        // Microsoft: SUMPRODUCT treats entries that are not numeric as 0, so a TRUE or FALSE zeroes its product.
        if (isLogical(first, index) || anyLogical(rest, index)) continue;
        let product = value;
        for (const array of rest) product = ops.times(product, array.values[index] ?? ops.zero);
        total = ops.plus(total, product);
      }
      return total;
    },
    SUMX2MY2: (args: readonly (T | ArrayArgument<T>)[]): T =>
      pairedSum('SUMX2MY2', args, (x, y) => ops.minus(square(x), square(y))),
    SUMX2PY2: (args: readonly (T | ArrayArgument<T>)[]): T =>
      pairedSum('SUMX2PY2', args, (x, y) => ops.plus(square(x), square(y))),
    SUMXMY2: (args: readonly (T | ArrayArgument<T>)[]): T =>
      pairedSum('SUMXMY2', args, (x, y) => square(ops.minus(x, y))),
  };
}
