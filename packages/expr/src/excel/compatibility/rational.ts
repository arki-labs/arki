/**
 * Rational implementations of the compatibility functions. A name left out is `not-in-domain` in Rational.
 *
 * Rational has the old names whose modern twin it has, and uses the twin's
 * code: the variances and the mode. STDEV and STDEVP are roots and every
 * distribution is `not-in-domain`, as their twins are.
 */
import { invariant } from '@arki/failure';

import { statisticalRational } from '../statistical/rational.js';
import type { RationalTable } from '../tables.js';
import type { compatibilityNames } from './names.js';

/** The Rational implementation of a modern statistical function; one this table names must exist. */
function twin(name: keyof typeof statisticalRational) {
  const builtin = statisticalRational[name];
  invariant(builtin !== undefined, `${name} has no Rational implementation`);
  return builtin;
}

export const compatibilityRational: RationalTable<typeof compatibilityNames> = {
  VAR: twin('VAR.S'),
  VARP: twin('VAR.P'),
  MODE: twin('MODE.SNGL'),
};
