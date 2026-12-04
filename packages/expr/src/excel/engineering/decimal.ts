/** Decimal implementations of the engineering functions. A name left out is `not-in-domain` in Decimal. */
import type { DecimalTable } from '../tables.js';
import type { engineeringNames } from './names.js';

export const engineeringDecimal: DecimalTable<typeof engineeringNames> = {};
