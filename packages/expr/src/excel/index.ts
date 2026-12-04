/**
 * `@arki/expr/excel`: the Excel formula language, names only. It reads names
 * in any case (`sum` is `SUM`) and with dots (`NORM.DIST`), and follows
 * Excel's operator rules: `2^3^2` is 64, `-2^2` is 4. A function name without
 * `(` reads as a variable (`PV(rate, 12, -100) * rate`). It holds no numeric
 * code: parse and print with it here, and evaluate with the language bound to
 * a domain, from `@arki/expr/excel/float`, `/decimal` or `/rational`.
 * `excelDomains` is the one export that loads those tables.
 */
import type { ConstantNameOf, FunctionNameOf } from '../language.js';
import { bindsFunction } from '../bindings.js';
import { excel as excelDecimal } from './decimal.js';
import { excel as excelFloat } from './float.js';
import { excel } from './language.js';
import { excel as excelRational } from './rational.js';

export type { ExcelErrorValue } from './errors.js';
export { EXCEL_ERROR_VALUES, ExcelError, excelError } from './errors.js';
export { excel } from './language.js';

/** A function name of the Excel language, in Excel's spelling. */
export type ExcelFunction = FunctionNameOf<typeof excel>;
/** A constant of the Excel language: `TRUE` or `FALSE`. */
export type ExcelConstant = ConstantNameOf<typeof excel>;

/**
 * The domains that implement the Excel function `name` (any case), read from
 * the bound tables: `['float', 'decimal', 'rational']` for `SUM`, `['float']`
 * for `NORM.DIST`, `[]` for a name Excel's language lacks. Route a formula
 * with it: in a domain it is missing from, the function is `not-in-domain`,
 * never a silent float fallback. It loads every domain's table, so import it
 * only where formulas are routed.
 *
 * ```ts
 * import { excelDomains } from '@arki/expr/excel';
 *
 * excelDomains('true'); // [] (TRUE is a constant, not a function)
 * ```
 */
export function excelDomains(name: string) {
  const spelling = excel.functionSpec(name)?.name;
  if (spelling === undefined) return [];
  return [excelFloat, excelDecimal, excelRational]
    .filter(bound => bindsFunction(bound, spelling))
    .map(bound => bound.bound);
}
