/**
 * `@arki/expr/excel/rational`: the Excel language bound to the Rational domain, so
 * `evaluate(text, { language: excel })` from `@arki/expr/rational` needs no
 * `functions` option. A function with no exact meaning
 * is `not-in-domain` at compile: there is no silent float fallback.
 */
import type { Rational } from '@arki/math/rational';
import { ratio } from '@arki/math/rational';

import { bindRational } from '../bindings.js';
import { compatibilityRational } from './compatibility/rational.js';
import { engineeringRational } from './engineering/rational.js';
import { ExcelError } from './errors.js';
import { financialRational } from './financial/rational.js';
import { excel as excelNames } from './language.js';
import { mathTrigRational } from './math-trig/rational.js';
import { statisticalRational } from './statistical/rational.js';

/** Excel has no value for `0^0`; every other power is the Rational domain's. */
function checkPower(base: Rational, exponent: Rational): void {
  if (base.isZero() && exponent.isZero()) throw new ExcelError('#NUM!', '0^0 has no value in Excel');
}

/** The Excel language with the Rational implementations of every function that has one. */
export const excel = bindRational(excelNames, {
  functions: {
    ...mathTrigRational,
    ...statisticalRational,
    ...financialRational,
    ...engineeringRational,
    ...compatibilityRational,
  },
  constants: { TRUE: ratio(1), FALSE: ratio(0) },
  checkPower,
});
