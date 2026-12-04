/**
 * Engineering functions of the Excel language: names, arities and step costs,
 * no numeric code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `sum` reads as `SUM`.
 */
import { MAX_BESSEL_ORDER } from '@arki/math/special';

import type { Node } from '../../ast.js';
import type { ExcelNames } from '../tables.js';

/**
 * A Bessel call takes about one recurrence step per unit of order, so it
 * counts its order against the steps budget: a literal order as written
 * (truncated, as Excel does), any other order at the worst case.
 */
function besselOrderCost(args: readonly Node[]): number {
  const order = args[1];
  const steps = order?.kind === 'number' ? Math.trunc(Number(order.raw)) : MAX_BESSEL_ORDER;
  return Math.min(Math.max(steps, 0), MAX_BESSEL_ORDER);
}

export const engineeringNames = {
  BESSELI: { arity: 2, extraCost: besselOrderCost },
  BESSELJ: { arity: 2, extraCost: besselOrderCost },
  BESSELK: { arity: 2, extraCost: besselOrderCost },
  BESSELY: { arity: 2, extraCost: besselOrderCost },
  ERF: { arity: [1, 2] },
  'ERF.PRECISE': { arity: 1 },
  ERFC: { arity: 1 },
  'ERFC.PRECISE': { arity: 1 },
  DELTA: { arity: [1, 2] },
  GESTEP: { arity: [1, 2] },
  BITAND: { arity: 2 },
  BITOR: { arity: 2 },
  BITXOR: { arity: 2 },
  BITLSHIFT: { arity: 2 },
  BITRSHIFT: { arity: 2 },
} as const satisfies ExcelNames;
