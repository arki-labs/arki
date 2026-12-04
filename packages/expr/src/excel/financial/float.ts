/** Float implementations of the financial functions. The type requires one for every name. */
import type { FloatTable } from '../tables.js';
import type { financialNames } from './names.js';

export const financialFloat: FloatTable<typeof financialNames> = {};
