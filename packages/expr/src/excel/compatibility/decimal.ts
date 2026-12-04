/** Decimal implementations of the compatibility functions. A name left out is `not-in-domain` in Decimal. */
import type { DecimalTable } from '../tables.js';
import type { compatibilityNames } from './names.js';

export const compatibilityDecimal: DecimalTable<typeof compatibilityNames> = {};
