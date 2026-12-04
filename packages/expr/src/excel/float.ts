/**
 * `@arki/expr/excel/float`: the Excel language bound to the float domain, so
 * `evaluate(text, { language: excel })` from `@arki/expr/float` needs no
 * `functions` option. Values are IEEE doubles, as Excel computes them.
 */
import { bindFloat } from '../bindings.js';
import { compatibilityFloat } from './compatibility/float.js';
import { engineeringFloat } from './engineering/float.js';
import { ExcelError, excelError } from './errors.js';
import { financialFloat } from './financial/float.js';
import { excel as excelNames } from './language.js';
import { mathTrigFloat } from './math-trig/float.js';
import { statisticalFloat } from './statistical/float.js';

/** Excel has no value for `0^0`; every other power is the float domain's. */
function checkPower(base: number, exponent: number): void {
  if (base === 0 && exponent === 0) throw new ExcelError('#NUM!', '0^0 has no value in Excel');
}

/** `f.sample` marks a point where Excel shows an error value as a gap (`NaN`), not the end of the sampling. */
function isGap(error: unknown): boolean {
  return error instanceof Error && excelError(error) !== undefined;
}

/** The Excel language with float implementations of every function. */
export const excel = bindFloat(excelNames, {
  functions: {
    ...mathTrigFloat,
    ...statisticalFloat,
    ...financialFloat,
    ...engineeringFloat,
    ...compatibilityFloat,
  },
  constants: { TRUE: 1, FALSE: 0 },
  checkPower,
  isGap,
});
