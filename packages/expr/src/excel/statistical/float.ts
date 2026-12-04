/** Float implementations of the statistical functions. The type requires one for every name. */
import type { FloatTable } from '../tables.js';
import type { statisticalNames } from './names.js';

export const statisticalFloat: FloatTable<typeof statisticalNames> = {};
