/**
 * Array constants as function inputs (Excel's `{1,2;3,4}`). An array is never
 * a value of its own: only an argument the function's definition lists in
 * `arrayArguments` takes one, and it reaches the implementation as an
 * {@link ArrayArgument} of the domain's numbers, built once at compile. An
 * array anywhere else (under `+`, as a scalar argument, as the whole result)
 * is the `misplaced-array` error. Shared by every domain's `compile`.
 */
import { InvalidArgumentError } from '@arki/math/errors';

import type { ArrayElement, ArrayNode, Node } from './ast.js';
import type { FunctionSpec } from './language.js';
import { ParseError } from './errors.js';

/** An array constant as a function receives it: `rows × columns` values of the domain, row by row. */
export type ArrayArgument<T> = {
  readonly rows: number;
  readonly columns: number;
  /** Row-major: `{1,2;3,4}` is `[1, 2, 3, 4]`. */
  readonly values: readonly T[];
};

/**
 * The implementation of a function whose definition declares
 * `arrayArguments`: each argument in those positions arrives as an
 * {@link ArrayArgument} when the formula wrote an array constant there, or as
 * a plain value when it wrote a scalar (Excel reads `SUMPRODUCT(5)` as a 1×1
 * array). Any other function stays a plain function of numbers.
 */
export type ArrayFunction<T> = { readonly arrays: (...args: (T | ArrayArgument<T>)[]) => T };

/** True when argument `index` of `spec` takes an array. */
export function takesArray(spec: FunctionSpec | undefined, index: number): boolean {
  const declared = spec?.arrayArguments;
  if (declared === undefined) return false;
  return 'from' in declared ? index >= declared.from : declared.includes(index);
}

/** The `misplaced-array` error for an array constant where no array is taken. */
export function misplacedArray(node: Node): ParseError {
  return new ParseError(
    'An array constant is only a function argument that takes an array, such as SUMPRODUCT({1,2},{3,4})',
    { code: 'misplaced-array', span: node.span, found: 'array constant' },
  );
}

/**
 * A function's implementation must match its definition: an `{ arrays }`
 * implementation exactly when the definition declares `arrayArguments`. A
 * mismatch is a bug in the host's tables, so it throws.
 */
export function checkArrayShape(name: string, spec: FunctionSpec | undefined, takesArrays: boolean): void {
  const declared = spec?.arrayArguments !== undefined;
  if (declared === takesArrays) return;
  throw new InvalidArgumentError(
    declared
      ? `Function "${name}" declares arrayArguments: its implementation must be { arrays: (...args) => value }`
      : `Function "${name}" has an { arrays } implementation but its definition declares no arrayArguments`,
  );
}

/**
 * The array a function receives for `node`, each element read by the domain's
 * own `element` (a literal, a signed literal or a constant such as `TRUE`).
 * A hand-built ragged or empty array is a bug and throws.
 */
export function arrayArgument<T>(node: ArrayNode, element: (element: ArrayElement) => T): ArrayArgument<T> {
  const columns = node.rows[0]?.length ?? 0;
  const values: T[] = [];
  for (const row of node.rows) {
    if (columns === 0 || row.length !== columns) {
      throw new InvalidArgumentError('An array constant needs at least one value and rows of one length');
    }
    for (const item of row) values.push(element(item));
  }
  return Object.freeze({ rows: node.rows.length, columns, values: Object.freeze(values) });
}
