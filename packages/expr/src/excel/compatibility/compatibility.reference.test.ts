/**
 * Every worked example from Microsoft's page for each compatibility function,
 * run through the bound Excel languages. A range in an example is written out
 * as its values, in the order the page lists them. Float results are compared
 * to the digits the page shows; the Decimal and Rational domains run the same
 * rows where they implement the function and must equal the shown value once
 * rounded the same way. The pages reuse the data of the modern twin's page,
 * and the values match the twin's rows in `statistical.reference.test.ts`.
 *
 * Pages: https://support.microsoft.com/en-us/excel/functions/<name>-function,
 * the name in lower case (`normsdist-function`).
 */
import { orThrow } from '@arki/failure';
import { describe, expect, it } from 'vitest';

import { evaluate as evaluateDecimal } from '../../decimal.js';
import { evaluate } from '../../float.js';
import { evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import { excelError } from '../index.js';
import { excel as excelRational } from '../rational.js';
import { compatibilityDecimal } from './decimal.js';
import { compatibilityRational } from './rational.js';

const PAGE = 'https://support.microsoft.com/en-us/excel/functions/';

/** [formula, the result as the page prints it]. */
type Example = readonly [formula: string, shown: string];

const SALES = '1345,1301,1368,1322,1310,1370,1318,1350,1303,1299';

const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  // stdev-function, stdevp-function, var-function, varp-function: the strength of 10 tools.
  stdev: [[`STDEV(${SALES})`, '27.46392']],
  stdevp: [[`STDEVP(${SALES})`, '26.05456']],
  var: [[`VAR(${SALES})`, '754.2667']],
  varp: [[`VARP(${SALES})`, '678.84']],
  mode: [['MODE(5.6,4,4,3,2,4)', '4']],
  normdist: [
    ['NORMDIST(42,40,1.5,TRUE)', '0.9087888'],
    ['NORMDIST(42,40,1.5,FALSE)', '0.10934005'],
  ],
  norminv: [['NORMINV(0.908789,40,1.5)', '42.000002']],
  normsdist: [['NORMSDIST(1.333333)', '0.908788726']],
  normsinv: [['NORMSINV(0.908789)', '1.3333347']],
  tdist: [
    ['TDIST(1.959999998,60,2)', '0.054645'],
    ['TDIST(1.959999998,60,1)', '0.027322'],
  ],
  // tinv-function reuses the T.INV.2T data; the last two rows are from the remarks of
  // https://github.com/MicrosoftDocs/VBA-Docs/blob/main/api/Excel.WorksheetFunction.TInv.md
  // The page prints TINV(2*0.05,10) as 1.812462; the true quantile is 1.8124611228 (Excel's
  // old TINV was off in the 6th decimal), so the row is held to the 5 digits both agree on.
  tinv: [
    ['TINV(0.546449,60)', '0.606533'],
    ['TINV(0.05,10)', '2.228139'],
    ['TINV(2*0.05,10)', '1.81246'],
  ],
  chidist: [['CHIDIST(18.307,10)', '0.0500006']],
  chiinv: [['CHIINV(0.050001,10)', '18.306973']],
  fdist: [['FDIST(15.2068649,6,4)', '0.01']],
  finv: [['FINV(0.01,6,4)', '15.206865']],
  betadist: [['BETADIST(2,8,10,1,3)', '0.6854706']],
  betainv: [['BETAINV(0.685470581,8,10,1,3)', '2']],
  binomdist: [['BINOMDIST(6,10,0.5,FALSE)', '0.2050781']],
  critbinom: [['CRITBINOM(6,0.5,0.75)', '4']],
  expondist: [
    ['EXPONDIST(0.2,10,TRUE)', '0.86466472'],
    ['EXPONDIST(0.2,10,FALSE)', '1.35335283'],
  ],
  gammadist: [
    ['GAMMADIST(10.00001131,9,2,FALSE)', '0.032639'],
    ['GAMMADIST(10.00001131,9,2,TRUE)', '0.068094'],
  ],
  gammainv: [['GAMMAINV(0.068094,9,2)', '10.0000112']],
  loginv: [['LOGINV(0.039084,3.5,1.2)', '4.0000252']],
  lognormdist: [['LOGNORMDIST(4,3.5,1.2)', '0.0390836']],
  negbinomdist: [['NEGBINOMDIST(10,5,0.25)', '0.055049']],
  hypgeomdist: [['HYPGEOMDIST(1,4,8,20)', '0.3633']],
  poisson: [
    ['POISSON(2,5,TRUE)', '0.124652'],
    ['POISSON(2,5,FALSE)', '0.084224'],
  ],
  weibull: [
    ['WEIBULL(105,20,100,TRUE)', '0.929581'],
    ['WEIBULL(105,20,100,FALSE)', '0.035589'],
  ],
  confidence: [['CONFIDENCE(0.05,2.5,50)', '0.692952']],
  // The array names: a range on the page is an array constant here.
  percentile: [['PERCENTILE({1,3,2,4},0.3)', '1.9']],
  percentrank: [
    ['PERCENTRANK({13,12,11,8,4,3,2,1,1,1},2)', '0.333'],
    ['PERCENTRANK({13,12,11,8,4,3,2,1,1,1},4)', '0.555'],
    ['PERCENTRANK({13,12,11,8,4,3,2,1,1,1},8)', '0.666'],
    ['PERCENTRANK({13,12,11,8,4,3,2,1,1,1},5)', '0.583'],
  ],
  quartile: [['QUARTILE({1,2,4,7,8,9,10,12},1)', '3.5']],
  covar: [['COVAR({3,2,4,5,6},{9,7,12,15,17})', '5.2']],
  chitest: [['CHITEST({58,35;11,25;10,23},{45.35,47.65;17.56,18.44;16.09,16.91})', '0.0003082']],
  ftest: [['FTEST({6,7,9,15,21},{20,28,31,38,40})', '0.648318']],
  ttest: [['TTEST({3,4,5,8,9,1,2,4,5},{6,19,3,2,14,4,5,17,1},2,1)', '0.196016']],
  ztest: [
    ['ZTEST({3,6,7,8,6,5,4,2,1,9},4)', '0.090574'],
    ['ZTEST({3,6,7,8,6,5,4,2,1,9},6)', '0.863043'],
  ],
};

/** Fraction digits the page shows. */
function shownDigits(shown: string): number {
  return shown.split('.')[1]?.length ?? 0;
}

const rows = Object.entries(EXAMPLES).flatMap(([page, examples]) =>
  examples.map(([formula, shown]) => ({ page: `${PAGE}${page}-function`, formula, shown })),
);

describe('compatibility functions: Microsoft examples (float)', () => {
  it.each(rows)('$formula = $shown ($page)', ({ formula, shown }) => {
    const result = evaluate(formula, { language: excelFloat });
    if (typeof result !== 'number') throw new TypeError(`${formula} failed: ${String(excelError(result))}`);
    expect(result).toBeCloseTo(Number(shown), shownDigits(shown));
  });

  it('has an example for each of the 37 names', () => {
    expect(Object.keys(EXAMPLES)).toHaveLength(37);
  });
});

/** The function a formula calls: `VAR(1, 2)` → `VAR`. */
function nameOf(formula: string): string {
  return formula.slice(0, formula.indexOf('('));
}

/** Each function the rows call, once, in order. */
function names(selected: typeof rows): string[] {
  return [...new Set(selected.map(({ formula }) => nameOf(formula)))];
}

describe('compatibility functions: Microsoft examples in the exact domains', () => {
  const decimalRows = rows.filter(({ formula }) => nameOf(formula) in compatibilityDecimal);
  const rationalRows = rows.filter(({ formula }) => nameOf(formula) in compatibilityRational);

  it.each(decimalRows)('Decimal: $formula = $shown', ({ formula, shown }) => {
    const result = orThrow(evaluateDecimal(formula, { language: excelDecimal, scale: 30, rounding: 'halfEven' }));
    expect(result.toFixed(shownDigits(shown))).toBe(Number(shown).toFixed(shownDigits(shown)));
  });

  it.each(rationalRows)('Rational: $formula = $shown', ({ formula, shown }) => {
    const result = orThrow(evaluateRational(formula, { language: excelRational }));
    expect(result.toDecimal({ scale: shownDigits(shown), rounding: 'halfUp' }).toString()).toBe(
      Number(shown).toFixed(shownDigits(shown)),
    );
  });

  it('runs the spreads, the mode and the exact array names in Decimal; Rational has no roots', () => {
    const exactArrays = ['PERCENTILE', 'PERCENTRANK', 'QUARTILE', 'COVAR'];
    expect(names(decimalRows)).toEqual(['STDEV', 'STDEVP', 'VAR', 'VARP', 'MODE', ...exactArrays]);
    expect(names(rationalRows)).toEqual(['VAR', 'VARP', 'MODE', ...exactArrays]);
  });
});
