/**
 * The list functions of every category: Excel's `number1, [number2], …`
 * arguments (SUM, AVERAGE, MAX, GCD, NPV's values, …), each one a typed
 * value or an array constant. The function sees one list of values: a typed
 * value as written (a typed TRUE is 1), an array's values row by row.
 *
 * TRUE and FALSE inside an array follow each function's documented rule:
 *
 * - `skip`: left out. SUM, PRODUCT, AVERAGE, MAX, COUNT, STDEV.S, NPV, …:
 *   "If an argument is an array or reference, only numbers in that array or
 *   reference are counted. Empty cells, logical values, or text in the array
 *   or reference are ignored."
 * - `count`: TRUE is 1 and FALSE is 0. The A variants (AVERAGEA, MAXA, MINA,
 *   STDEVA, STDEVPA, VARA, VARPA): "Arguments that contain TRUE evaluate as
 *   1; arguments that contain text or FALSE evaluate as 0". COUNTA counts
 *   every value that is not empty.
 * - `reject`: #VALUE!. GCD, LCM and MULTINOMIAL: "If any argument is
 *   nonnumeric, … returns the #VALUE! error value."
 *
 * A list left with no value is the function's `empty` error, or the value
 * its own code gives for no values (0 for SUM, COUNT, MAX, PRODUCT, …).
 */
import type { ArrayArgument, ArrayFunction } from '../arrays.js';
import type { Builtin, Variadic } from '../exact.js';
import { ExcelError } from './errors.js';
import { isLogical, isNumber, onlyNumbers } from './math-trig/arrays.js';

/** What a list function does with TRUE or FALSE inside an array; see the file comment. */
type Logicals = 'skip' | 'count' | 'reject';

/** An Excel error value a function can throw. */
type ErrorValue = ConstructorParameters<typeof ExcelError>[0];

type ListRule = { readonly logicals: Logicals; readonly empty?: ErrorValue };

const SKIP = { logicals: 'skip' } as const;
const COUNT = { logicals: 'count' } as const;
const REJECT = { logicals: 'reject' } as const;

/** Each list function's rule, written once for every domain. Old names call their twin, so they share its rule. */
const listRules = {
  // Math & trigonometry.
  SUM: SKIP,
  PRODUCT: SKIP,
  SUMSQ: SKIP,
  GCD: REJECT,
  LCM: REJECT,
  MULTINOMIAL: REJECT,
  // Statistical.
  AVERAGE: { logicals: 'skip', empty: '#DIV/0!' },
  AVERAGEA: COUNT,
  MEDIAN: { logicals: 'skip', empty: '#NUM!' },
  MAX: SKIP,
  MAXA: COUNT,
  MIN: SKIP,
  MINA: COUNT,
  'MODE.SNGL': { logicals: 'skip', empty: '#N/A' },
  COUNT: SKIP,
  COUNTA: COUNT,
  'VAR.S': { logicals: 'skip', empty: '#DIV/0!' },
  'VAR.P': { logicals: 'skip', empty: '#DIV/0!' },
  VARA: COUNT,
  VARPA: COUNT,
  'STDEV.S': { logicals: 'skip', empty: '#DIV/0!' },
  'STDEV.P': { logicals: 'skip', empty: '#DIV/0!' },
  STDEVA: COUNT,
  STDEVPA: COUNT,
  AVEDEV: { logicals: 'skip', empty: '#NUM!' },
  DEVSQ: { logicals: 'skip', empty: '#NUM!' },
  GEOMEAN: { logicals: 'skip', empty: '#NUM!' },
  HARMEAN: { logicals: 'skip', empty: '#NUM!' },
  SKEW: { logicals: 'skip', empty: '#DIV/0!' },
  'SKEW.P': { logicals: 'skip', empty: '#DIV/0!' },
  KURT: { logicals: 'skip', empty: '#DIV/0!' },
  // Financial: NPV's rate is a typed value, so the list is never empty.
  NPV: SKIP,
} as const satisfies Readonly<Record<string, ListRule>>;

/** A list function's name, in Excel's spelling. */
export type ListName = keyof typeof listRules;

/** One list of the arguments' values, TRUE and FALSE inside arrays handled by `name`'s rule. */
export function listOf<T>(
  args: readonly (T | ArrayArgument<T>)[],
  isValue: (arg: T | ArrayArgument<T>) => arg is T,
  name: ListName,
): T[] {
  const rule: ListRule = listRules[name];
  const values: T[] = [];
  for (const arg of args) {
    if (isValue(arg)) {
      values.push(arg);
      continue;
    }
    const array = rule.logicals === 'reject' ? onlyNumbers(name, arg) : arg;
    for (const [index, value] of array.values.entries()) {
      if (rule.logicals === 'skip' && isLogical(array, index)) continue;
      values.push(value);
    }
  }
  if (values.length === 0 && rule.empty !== undefined) {
    throw new ExcelError(rule.empty, `${name} needs a number; TRUE and FALSE in an array are ignored`);
  }
  return values;
}

/**
 * A float list function that takes array constants: `call` over the list of
 * values. The list is passed whole, never spread, so a long array stays
 * under the engines' limits on call arguments.
 */
export function floatList(name: ListName, call: (values: readonly number[]) => number): ArrayFunction<number> {
  return { arrays: (...args) => call(listOf(args, isNumber, name)) };
}

/** An exact list function that takes array constants: the domain's `variadic` over the list of values. */
export function exactList<T, S>(
  name: ListName,
  isValue: (arg: T | ArrayArgument<T>) => arg is T,
  { variadic }: { readonly variadic: Variadic<T, S> },
): Builtin<T, S> {
  return { arrays: (args, env) => variadic(listOf(args, isValue, name), env) };
}
