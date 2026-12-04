/** Decimal implementations of the engineering functions. A name left out is `not-in-domain` in Decimal. */
import type { Decimal } from '@arki/math/decimal';
import { decimal } from '@arki/math/decimal';

import type { DecimalTable } from '../tables.js';
import type { engineeringNames } from './names.js';
import { bitAnd, bitLeftShift, bitOr, bitRightShift, bitXor, notWhole } from './bits.js';

// ERF* and BESSEL* have no exact value, so Decimal leaves them out (not-in-domain).

const ZERO = decimal(0);
const ONE = decimal(1);

function whole(value: Decimal, name: string): bigint {
  if (!value.isInteger()) throw notWhole(name);
  return value.toBigInt();
}

export const engineeringDecimal: DecimalTable<typeof engineeringNames> = {
  DELTA: { unary: a => (a.isZero() ? ONE : ZERO), binary: (a, b) => (a.eq(b) ? ONE : ZERO) },
  GESTEP: { unary: value => (value.isNegative() ? ZERO : ONE), binary: (value, step) => (value.gte(step) ? ONE : ZERO) },
  BITAND: { binary: (a, b) => decimal(bitAnd(whole(a, 'BITAND'), whole(b, 'BITAND'))) },
  BITOR: { binary: (a, b) => decimal(bitOr(whole(a, 'BITOR'), whole(b, 'BITOR'))) },
  BITXOR: { binary: (a, b) => decimal(bitXor(whole(a, 'BITXOR'), whole(b, 'BITXOR'))) },
  BITLSHIFT: {
    binary: (value, places) => decimal(bitLeftShift(whole(value, 'BITLSHIFT'), whole(places, 'BITLSHIFT'))),
  },
  BITRSHIFT: {
    binary: (value, places) => decimal(bitRightShift(whole(value, 'BITRSHIFT'), whole(places, 'BITRSHIFT'))),
  },
};
