/** Excel `MODE.SNGL` for every domain. */
import { ExcelError } from '../errors.js';

/**
 * The first value, in argument order, of those that occur most often: Excel
 * `MODE.SNGL`. `#N/A` when no value occurs twice. `key` names equal values
 * alike (`1.0` and `1`).
 */
export function firstMode<T>(values: readonly T[], key: (value: T) => string | number): T {
  const counts = new Map<string | number, number>();
  let best = 0;
  for (const value of values) {
    const name = key(value);
    const count = (counts.get(name) ?? 0) + 1;
    counts.set(name, count);
    if (count > best) best = count;
  }
  if (best >= 2) for (const value of values) if (counts.get(key(value)) === best) return value;
  throw new ExcelError('#N/A', 'MODE.SNGL found no value that occurs more than once');
}
