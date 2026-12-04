/** Decimal implementations of the financial functions. A name left out is `not-in-domain` in Decimal. */
import type { DecimalTable } from '../tables.js';
import type { financialNames } from './names.js';

export const financialDecimal: DecimalTable<typeof financialNames> = {};
