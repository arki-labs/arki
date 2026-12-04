/**
 * Decimal implementations of the compatibility functions. A name left out is `not-in-domain` in Decimal.
 *
 * Decimal has the old names whose modern twin it has, and uses the twin's
 * code: the spreads and the mode. Every distribution is `not-in-domain`, as
 * its twin is (no float fallback).
 */
import { invariant } from '@arki/failure';

import { statisticalDecimal } from '../statistical/decimal.js';
import type { DecimalTable } from '../tables.js';
import type { compatibilityNames } from './names.js';

/** The Decimal implementation of a modern statistical function; one this table names must exist. */
function twin(name: keyof typeof statisticalDecimal) {
  const builtin = statisticalDecimal[name];
  invariant(builtin !== undefined, `${name} has no Decimal implementation`);
  return builtin;
}

export const compatibilityDecimal: DecimalTable<typeof compatibilityNames> = {
  STDEV: twin('STDEV.S'),
  STDEVP: twin('STDEV.P'),
  VAR: twin('VAR.S'),
  VARP: twin('VAR.P'),
  MODE: twin('MODE.SNGL'),
};
