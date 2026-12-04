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
import { renamedBuiltin } from './renamed.js';

/** The Rational implementation of the twin under the old name, its errors named for `old`; the twin must exist. */
function alias(old: Extract<keyof typeof compatibilityNames, string>, twin: keyof typeof statisticalRational) {
  const builtin = statisticalRational[twin];
  invariant(builtin !== undefined, `${twin} has no Rational implementation`);
  return renamedBuiltin(builtin, old, twin);
}

export const compatibilityRational: RationalTable<typeof compatibilityNames> = {
  VAR: alias('VAR', 'VAR.S'),
  VARP: alias('VARP', 'VAR.P'),
  MODE: alias('MODE', 'MODE.SNGL'),
};
