/** Decimal implementations of the statistical functions. A name left out is `not-in-domain` in Decimal. */
import type { DecimalTable } from '../tables.js';
import type { statisticalNames } from './names.js';

export const statisticalDecimal: DecimalTable<typeof statisticalNames> = {};
