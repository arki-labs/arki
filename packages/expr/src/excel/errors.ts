/**
 * Excel error values (phase 1: numbers only). An Excel function throws
 * `ExcelError` where Excel's rule differs from the plain math error; every
 * other failure maps to its Excel value through `excelError`.
 */
import {
  ConvergenceError,
  DivisionByZeroError,
  EmptyDataError,
  InvalidArgumentError,
  MathError,
  NumericRangeError,
} from '@arki/math/errors';

import type { EvaluateFailure } from '../errors.js';
import { EXPR_ERROR_CODES, ParseError } from '../errors.js';

/** Excel's error values that a numeric formula can produce. The one list; {@link ExcelErrorValue} is derived from it. */
export const EXCEL_ERROR_VALUES = ['#DIV/0!', '#NUM!', '#N/A', '#VALUE!', '#NAME?'] as const;

/** An Excel error value, such as `'#NUM!'`. */
export type ExcelErrorValue = (typeof EXCEL_ERROR_VALUES)[number];

/** A function's own Excel rule has no value for its arguments. `#NAME?` is never thrown: it comes from the parser. */
export class ExcelError extends MathError {
  readonly code = EXPR_ERROR_CODES.excel;
  readonly remediation = 'Change the arguments to the range the Excel function documents.';
  /** The value Excel shows in the cell. */
  readonly value: Exclude<ExcelErrorValue, '#NAME?'>;

  constructor(value: Exclude<ExcelErrorValue, '#NAME?'>, message: string) {
    super(`${value} ${message}`);
    this.value = value;
  }
}

/** The error behind a failure: its `cause`, or the error itself. */
function errorOf(problem: EvaluateFailure | Error): unknown {
  return problem instanceof Error ? problem : problem.cause;
}

/**
 * The Excel error value for what `evaluate` returned instead of a number (or
 * for an error a compiled function threw): `#DIV/0!` for a division by zero
 * or an empty data set, `#NUM!` for a value out of range or a search that did
 * not converge, `#NAME?` for an unknown name, `#VALUE!` for an array constant
 * where no array is taken. `undefined` when Excel has no
 * value for it, such as an over-budget expression or a Decimal step that needs
 * a rounding mode.
 *
 * ```ts
 * import { excelError } from '@arki/expr/excel';
 * import { excel } from '@arki/expr/excel/float';
 * import { evaluate } from '@arki/expr/float';
 *
 * const result = evaluate('1/0', { language: excel });
 * typeof result === 'number' ? result : excelError(result); // '#DIV/0!'
 * ```
 */
export function excelError(problem: EvaluateFailure | Error): ExcelErrorValue | undefined {
  const error = errorOf(problem);
  if (error instanceof ExcelError) return error.value;
  if (error instanceof DivisionByZeroError || error instanceof EmptyDataError) return '#DIV/0!';
  if (
    error instanceof NumericRangeError ||
    error instanceof InvalidArgumentError ||
    error instanceof ConvergenceError
  ) {
    return '#NUM!';
  }
  if (error instanceof ParseError && (error.code === 'unknown-name' || error.code === 'not-a-function')) {
    return '#NAME?';
  }
  // An array where Excel wants one value: the wrong type of argument.
  if (error instanceof ParseError && error.code === 'misplaced-array') return '#VALUE!';
  return undefined;
}
