/** Decimal implementations of the math & trigonometry functions. A name left out is `not-in-domain` in Decimal. */
import type { DecimalTable } from '../tables.js';
import type { mathTrigNames } from './names.js';

export const mathTrigDecimal: DecimalTable<typeof mathTrigNames> = {};
