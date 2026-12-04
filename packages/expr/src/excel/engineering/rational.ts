/** Rational implementations of the engineering functions. A name left out is `not-in-domain` in Rational. */
import type { Rational } from '@arki/math/rational';
import { ratio } from '@arki/math/rational';

import type { RationalTable } from '../tables.js';
import type { engineeringNames } from './names.js';
import { bitAnd, bitLeftShift, bitOr, bitRightShift, bitXor, notWhole } from './bits.js';

// ERF* and BESSEL* have no exact value, so Rational leaves them out (not-in-domain).

const ZERO = ratio(0);
const ONE = ratio(1);

function whole(value: Rational, name: string): bigint {
  if (!value.isInteger()) throw notWhole(name);
  return value.toBigInt();
}

export const engineeringRational: RationalTable<typeof engineeringNames> = {
  DELTA: { unary: a => (a.isZero() ? ONE : ZERO), binary: (a, b) => (a.eq(b) ? ONE : ZERO) },
  GESTEP: { unary: value => (value.isNegative() ? ZERO : ONE), binary: (value, step) => (value.gte(step) ? ONE : ZERO) },
  BITAND: { binary: (a, b) => ratio(bitAnd(whole(a, 'BITAND'), whole(b, 'BITAND'))) },
  BITOR: { binary: (a, b) => ratio(bitOr(whole(a, 'BITOR'), whole(b, 'BITOR'))) },
  BITXOR: { binary: (a, b) => ratio(bitXor(whole(a, 'BITXOR'), whole(b, 'BITXOR'))) },
  BITLSHIFT: {
    binary: (value, places) => ratio(bitLeftShift(whole(value, 'BITLSHIFT'), whole(places, 'BITLSHIFT'))),
  },
  BITRSHIFT: {
    binary: (value, places) => ratio(bitRightShift(whole(value, 'BITRSHIFT'), whole(places, 'BITRSHIFT'))),
  },
};
