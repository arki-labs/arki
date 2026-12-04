/**
 * Rational implementations of the math & trigonometry functions. A name left out is `not-in-domain` in Rational:
 * roots, logarithms, π and trigonometry have no exact fraction.
 */
import type { Rational } from '@arki/math/rational';
import { isRational, ratio } from '@arki/math/rational';
import type { RoundingMode } from '@arki/math/rounding';

import type { RationalTable } from '../tables.js';
import type { ExactOps } from './exact-table.js';
import type { mathTrigNames } from './names.js';
import { squareArray } from './arrays.js';
import { exactDeterminant } from './determinant.js';
import { exactMathTrig } from './exact-table.js';

/** `value` rounded to an integer in `mode`. */
function toInteger(value: Rational, mode: RoundingMode): bigint {
  return value.toDecimal({ scale: 0, rounding: mode }).toBigInt();
}

const RATIONAL_OPS: ExactOps<Rational> = {
  isValue: isRational,
  integer: value => ratio(value),
  quotient: (a, b, mode) => toInteger(a.dividedBy(b), mode),
  places: (value, digits, mode) => {
    const unit = ratio(10n ** BigInt(Math.abs(digits)));
    return digits >= 0
      ? ratio(toInteger(value.times(unit), mode)).dividedBy(unit)
      : ratio(toInteger(value.dividedBy(unit), mode)).times(unit);
  },
  plus: (a, b) => a.plus(b),
  minus: (a, b) => a.minus(b),
  times: (a, b) => a.times(b),
  sign: value => value.sign(),
  negate: value => value.negated(),
};

export const mathTrigRational: RationalTable<typeof mathTrigNames> = {
  ...exactMathTrig(RATIONAL_OPS),
  MDETERM: { arrays: args => exactDeterminant(squareArray(args[0], isRational)) },
};
