/**
 * `@arki/expr/excel`: the Excel formula language, names only. It reads names
 * in any case (`sum` is `SUM`) and with dots (`NORM.DIST`), and follows
 * Excel's operator rules: `2^3^2` is 64, `-2^2` is 4. A function name without
 * `(` reads as a variable (`PV(rate, 12, -100) * rate`). It holds no numeric
 * code: parse and print with it here, and evaluate with the language bound to
 * a domain, from `@arki/expr/excel/float`, `/decimal` or `/rational`.
 */
import type { ConstantNameOf, FunctionNameOf } from '../language.js';
import { defineLanguage } from '../language.js';
import { compatibilityNames } from './compatibility/names.js';
import { engineeringNames } from './engineering/names.js';
import { financialNames } from './financial/names.js';
import { mathTrigNames } from './math-trig/names.js';
import { statisticalNames } from './statistical/names.js';

export type { ExcelErrorValue } from './errors.js';
export { EXCEL_ERROR_VALUES, ExcelError, excelError } from './errors.js';

/** The Excel language: every function of phase 1, and the constants `TRUE` (1) and `FALSE` (0). */
export const excel = defineLanguage({
  rules: {
    case: 'insensitive',
    dottedNames: true,
    power: 'left',
    negation: 'before-power',
    variablesShadowFunctions: true,
  },
  functions: {
    ...mathTrigNames,
    ...statisticalNames,
    ...financialNames,
    ...engineeringNames,
    ...compatibilityNames,
  },
  constants: { TRUE: {}, FALSE: {} },
});

/** A function name of the Excel language, in Excel's spelling. */
export type ExcelFunction = FunctionNameOf<typeof excel>;
/** A constant of the Excel language: `TRUE` or `FALSE`. */
export type ExcelConstant = ConstantNameOf<typeof excel>;
