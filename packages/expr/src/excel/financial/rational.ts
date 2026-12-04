/** Rational implementations of the financial functions. A name left out is `not-in-domain` in Rational. */
import type { RationalTable } from '../tables.js';
import type { financialNames } from './names.js';

export const financialRational: RationalTable<typeof financialNames> = {};
