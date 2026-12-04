/**
 * An old name calls its modern twin, and the twin's errors name the twin
 * (`NORM.DIST needs …`). The user typed the old name, so every error that
 * Excel shows as a value is retold under that name (`NORMDIST needs …`). The
 * Excel error value stays. Errors Excel has no value for (an over-budget
 * expression, an abort, a bug) pass through untouched.
 */
import type { Builtin } from '../../exact.js';
import { ExcelError, excelError } from '../errors.js';

/** Throws `error` again, named for `old` where it named `twin`; a message without `twin` gets an `old:` prefix. */
export function throwRenamed(error: unknown, old: string, twin: string): never {
  if (!(error instanceof Error)) throw error;
  const value = excelError(error);
  if (value === undefined || value === '#NAME?') throw error;
  // ExcelError's message starts with its value and a space: `#NUM! NORM.DIST needs …`.
  const body = error instanceof ExcelError ? error.message.slice(value.length + 1) : error.message;
  throw new ExcelError(value, body.includes(twin) ? body.split(twin).join(old) : `${old}: ${body}`);
}

/** `call`, with its errors named for `old`. */
export function renamed<A extends unknown[], R>(call: (...args: A) => R, old: string, twin: string) {
  return (...args: A): R => {
    try {
      return call(...args);
    } catch (error) {
      return throwRenamed(error, old, twin);
    }
  };
}

/** An exact-domain twin's implementation, with its errors named for `old`. */
export function renamedBuiltin<T, S>(builtin: Builtin<T, S>, old: string, twin: string): Builtin<T, S> {
  const { unary, binary, variadic, arrays } = builtin;
  return {
    ...(unary === undefined ? {} : { unary: renamed(unary, old, twin) }),
    ...(binary === undefined ? {} : { binary: renamed(binary, old, twin) }),
    ...(variadic === undefined ? {} : { variadic: renamed(variadic, old, twin) }),
    ...(arrays === undefined ? {} : { arrays: renamed(arrays, old, twin) }),
  };
}
