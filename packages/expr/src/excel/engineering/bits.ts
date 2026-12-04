/**
 * Excel's bit functions on `bigint`, shared by every domain: each domain turns
 * its values into integers first (a fraction is `notWhole`), so the rules live in one place.
 * A number must be an integer in 0 ≤ n < 2^48, a shift an integer with
 * |shift| ≤ 53, and a shifted result must stay below 2^48; anything else is
 * #NUM!. https://support.microsoft.com/en-us/excel/functions/bitlshift-function
 */
import { ExcelError } from '../errors.js';

/** Excel's bit functions take and return integers below 2^48. */
const BIT_LIMIT = 2n ** 48n;
/** Excel refuses a shift by more than 53 places either way. */
const MAX_SHIFT = 53n;

/** A fraction where a bit function needs a whole number: #NUM! (BITAND: "If either argument is a non-integer, #NUM!"). */
export function notWhole(name: string): ExcelError {
  return new ExcelError('#NUM!', `${name} takes whole numbers only`);
}

function operand(value: bigint, name: string): bigint {
  if (value < 0n || value >= BIT_LIMIT) throw new ExcelError('#NUM!', `${name} takes numbers from 0 to 2^48 - 1`);
  return value;
}

function shifted(value: bigint, places: bigint, name: string): bigint {
  if (places > MAX_SHIFT || places < -MAX_SHIFT) throw new ExcelError('#NUM!', `${name} shifts by at most 53 places`);
  const result = places >= 0n ? operand(value, name) << places : operand(value, name) >> -places;
  if (result >= BIT_LIMIT) throw new ExcelError('#NUM!', `${name}: the result is 2^48 or more`);
  return result;
}

export function bitAnd(a: bigint, b: bigint): bigint {
  return operand(a, 'BITAND') & operand(b, 'BITAND');
}

export function bitOr(a: bigint, b: bigint): bigint {
  return operand(a, 'BITOR') | operand(b, 'BITOR');
}

export function bitXor(a: bigint, b: bigint): bigint {
  return operand(a, 'BITXOR') ^ operand(b, 'BITXOR');
}

/** A negative shift goes right. */
export function bitLeftShift(value: bigint, places: bigint): bigint {
  return shifted(value, places, 'BITLSHIFT');
}

/** A negative shift goes left. */
export function bitRightShift(value: bigint, places: bigint): bigint {
  return shifted(value, -places, 'BITRSHIFT');
}
