/**
 * Decimal implementations of the compatibility functions. A name left out is `not-in-domain` in Decimal.
 *
 * Decimal has the old names whose modern twin it has, and uses the twin's
 * code: the spreads, the mode, the percentiles, the quartiles, the percent
 * rank and the covariance. Every distribution and test is `not-in-domain`, as
 * its twin is (no float fallback).
 */
import { invariant } from '@arki/failure';

import { statisticalDecimal } from '../statistical/decimal.js';
import type { DecimalTable } from '../tables.js';
import type { compatibilityNames } from './names.js';
import { renamedBuiltin } from './renamed.js';

/** The Decimal implementation of the twin under the old name, its errors named for `old`; the twin must exist. */
function alias(old: Extract<keyof typeof compatibilityNames, string>, twin: keyof typeof statisticalDecimal) {
  const builtin = statisticalDecimal[twin];
  invariant(builtin !== undefined, `${twin} has no Decimal implementation`);
  return renamedBuiltin(builtin, old, twin);
}

export const compatibilityDecimal: DecimalTable<typeof compatibilityNames> = {
  STDEV: alias('STDEV', 'STDEV.S'),
  STDEVP: alias('STDEVP', 'STDEV.P'),
  VAR: alias('VAR', 'VAR.S'),
  VARP: alias('VARP', 'VAR.P'),
  MODE: alias('MODE', 'MODE.SNGL'),
  PERCENTILE: alias('PERCENTILE', 'PERCENTILE.INC'),
  PERCENTRANK: alias('PERCENTRANK', 'PERCENTRANK.INC'),
  QUARTILE: alias('QUARTILE', 'QUARTILE.INC'),
  COVAR: alias('COVAR', 'COVARIANCE.P'),
};
