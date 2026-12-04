/**
 * `@arki/expr/excel/decimal`: the Excel language bound to the Decimal domain, so
 * `evaluate(text, { language: excel })` from `@arki/expr/decimal` needs no
 * `functions` option. A function with no exact or context-rounded meaning
 * is `not-in-domain` at compile: there is no silent float fallback.
 */
import type { Decimal } from '@arki/math/decimal';
import { decimal } from '@arki/math/decimal';

import { bindDecimal } from '../bindings.js';
import { compatibilityDecimal } from './compatibility/decimal.js';
import { engineeringDecimal } from './engineering/decimal.js';
import { ExcelError } from './errors.js';
import { financialDecimal } from './financial/decimal.js';
import { excel as excelNames } from './language.js';
import { mathTrigDecimal } from './math-trig/decimal.js';
import { statisticalDecimal } from './statistical/decimal.js';

/** Excel has no value for `0^0`; every other power is the Decimal domain's. */
function checkPower(base: Decimal, exponent: Decimal): void {
  if (base.isZero() && exponent.isZero()) throw new ExcelError('#NUM!', '0^0 has no value in Excel');
}

/** The Excel language with the Decimal implementations of every function that has one. */
export const excel = bindDecimal(excelNames, {
  functions: {
    ...mathTrigDecimal,
    ...statisticalDecimal,
    ...financialDecimal,
    ...engineeringDecimal,
    ...compatibilityDecimal,
  },
  constants: { TRUE: decimal(1), FALSE: decimal(0) },
  checkPower,
});
