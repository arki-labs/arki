/**
 * Engineering functions of the Excel language: names, arities and step costs,
 * no numeric code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `sum` reads as `SUM`.
 */
import type { ExcelNames } from '../tables.js';

export const engineeringNames = {
  BESSELI: { arity: 2 },
  BESSELJ: { arity: 2 },
  BESSELK: { arity: 2 },
  BESSELY: { arity: 2 },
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
