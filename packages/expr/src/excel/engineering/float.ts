/** Float implementations of the engineering functions. The type requires one for every name. */
import { erf, erfc } from '@arki/math/distributions';
import { besselI, besselJ, besselK, besselY, MAX_BESSEL_ORDER } from '@arki/math/special';

import type { FloatTable } from '../tables.js';
import type { engineeringNames } from './names.js';
import { ExcelError } from '../errors.js';
import { bitAnd, bitLeftShift, bitOr, bitRightShift, bitXor, notWhole } from './bits.js';

/** Excel truncates a Bessel order and has no value below 0; above the library's cap there is none either. */
function orderOf(n: number, name: string): number {
  const order = Math.trunc(n);
  if (order < 0) throw new ExcelError('#NUM!', `${name} takes an order of 0 or more`);
  if (order > MAX_BESSEL_ORDER) throw new ExcelError('#NUM!', `${name} takes an order of at most ${MAX_BESSEL_ORDER}`);
  return order;
}

function whole(value: number, name: string): bigint {
  if (!Number.isInteger(value)) throw notWhole(name);
  return BigInt(value);
}

export const engineeringFloat: FloatTable<typeof engineeringNames> = {
  // Excel writes the point first: BESSELJ(x, n) is J_n(x).
  BESSELI: (x, n) => besselI(orderOf(n, 'BESSELI'), x),
  BESSELJ: (x, n) => besselJ(orderOf(n, 'BESSELJ'), x),
  // At x ≤ 0, K and Y are complex or infinite: the library throws or returns ±Infinity, both #NUM!.
  BESSELK: (x, n) => besselK(orderOf(n, 'BESSELK'), x),
  BESSELY: (x, n) => besselY(orderOf(n, 'BESSELY'), x),
  // ERF(lower, upper) integrates from lower to upper: erf(upper) − erf(lower).
  ERF: (lower: number, upper?: number) => (upper === undefined ? erf(lower) : erf(upper) - erf(lower)),
  'ERF.PRECISE': x => erf(x),
  ERFC: x => erfc(x),
  'ERFC.PRECISE': x => erfc(x),
  DELTA: (a, b = 0) => (a === b ? 1 : 0),
  GESTEP: (value, step = 0) => (value >= step ? 1 : 0),
  BITAND: (a, b) => Number(bitAnd(whole(a, 'BITAND'), whole(b, 'BITAND'))),
  BITOR: (a, b) => Number(bitOr(whole(a, 'BITOR'), whole(b, 'BITOR'))),
  BITXOR: (a, b) => Number(bitXor(whole(a, 'BITXOR'), whole(b, 'BITXOR'))),
  BITLSHIFT: (value, places) => Number(bitLeftShift(whole(value, 'BITLSHIFT'), whole(places, 'BITLSHIFT'))),
  BITRSHIFT: (value, places) => Number(bitRightShift(whole(value, 'BITRSHIFT'), whole(places, 'BITRSHIFT'))),
};
