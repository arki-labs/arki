/**
 * Every worked example from Microsoft's page for each statistical function,
 * run through the bound Excel languages. A range in an example is written out
 * as its values, in the order the page lists them. Float results are compared
 * to the digits the page shows; the Decimal and Rational domains run the same
 * rows where they implement the function and must equal the shown value once
 * rounded the same way.
 *
 * Pages: https://support.microsoft.com/en-us/excel/functions/<name>-function,
 * the name in lower case with dots as dashes (`norm-s-dist-function`).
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
import { statisticalDecimal } from './decimal.js';
import { statisticalRational } from './rational.js';

const PAGE = 'https://support.microsoft.com/en-us/excel/functions/';

/** [formula, the result as the page prints it]. */
type Example = readonly [formula: string, shown: string];

const SALES = '1345,1301,1368,1322,1310,1370,1318,1350,1303,1299';
const DEVIATIONS = '4,5,8,7,11,4,3';
const SHAPE = '3,4,5,2,3,4,5,6,4,7';

const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  // average-function: data 10, 7, 9, 27, 2.
  average: [
    ['AVERAGE(10,7,9,27,2)', '11'],
    ['AVERAGE(10,7,9,27,2,5)', '10'],
  ],
  // averagea-function: data 10, 7, 9, 2 and the text "Not available", which counts as 0.
  averagea: [['AVERAGEA(10,7,9,2,0)', '5.6']],
  // median-function: data 1 to 6.
  median: [
    ['MEDIAN(1,2,3,4,5)', '3'],
    ['MEDIAN(1,2,3,4,5,6)', '3.5'],
  ],
  max: [
    ['MAX(10,7,9,27,2)', '27'],
    ['MAX(10,7,9,27,2,30)', '30'],
  ],
  min: [
    ['MIN(10,7,9,27,2)', '2'],
    ['MIN(10,7,9,27,2,0)', '0'],
  ],
  // maxa-function and mina-function: a typed TRUE counts as 1 and FALSE as 0.
  maxa: [['MAXA(0,0.2,0.5,0.4,TRUE)', '1']],
  mina: [['MINA(FALSE,0.2,0.5,0.4,0.8)', '0']],
  'mode-sngl': [['MODE.SNGL(5.6,4,4,3,2,4)', '4']],
  'var-s': [[`VAR.S(${SALES})`, '754.2667']],
  'var-p': [[`VAR.P(${SALES})`, '678.84']],
  vara: [[`VARA(${SALES})`, '754.2667']],
  varpa: [[`VARPA(${SALES})`, '678.84']],
  'stdev-s': [[`STDEV.S(${SALES})`, '27.46392']],
  'stdev-p': [[`STDEV.P(${SALES})`, '26.05456']],
  stdeva: [[`STDEVA(${SALES})`, '27.46392']],
  stdevpa: [[`STDEVPA(${SALES})`, '26.05456']],
  avedev: [['AVEDEV(4,5,6,7,5,4,3)', '1.020408163']],
  devsq: [[`DEVSQ(${DEVIATIONS})`, '48']],
  geomean: [[`GEOMEAN(${DEVIATIONS})`, '5.476987']],
  harmean: [[`HARMEAN(${DEVIATIONS})`, '5.028376']],
  skew: [[`SKEW(${SHAPE})`, '0.359543']],
  'skew-p': [[`SKEW.P(${SHAPE})`, '0.303193']],
  kurt: [[`KURT(${SHAPE})`, '-0.151799637']],
  'norm-dist': [
    ['NORM.DIST(42,40,1.5,TRUE)', '0.9087888'],
    ['NORM.DIST(42,40,1.5,FALSE)', '0.10934005'],
  ],
  'norm-inv': [['NORM.INV(0.908789,40,1.5)', '42.000002']],
  'norm-s-dist': [
    ['NORM.S.DIST(1.333333,TRUE)', '0.908788726'],
    ['NORM.S.DIST(1.333333,FALSE)', '0.164010148'],
  ],
  'norm-s-inv': [['NORM.S.INV(0.908789)', '1.3333347']],
  standardize: [['STANDARDIZE(42,40,1.5)', '1.33333333']],
  gauss: [['GAUSS(2)', '0.47725']],
  phi: [['PHI(0.75)', '0.301137432']],
  'confidence-norm': [['CONFIDENCE.NORM(0.05,2.5,50)', '0.692952']],
  't-dist': [
    ['T.DIST(60,1,TRUE)', '0.99469533'],
    ['T.DIST(8,3,FALSE)', '0.00073691'],
  ],
  't-dist-rt': [['T.DIST.RT(1.959999998,60)', '0.027322']],
  't-dist-2t': [['T.DIST.2T(1.959999998,60)', '0.054645']],
  't-inv': [['T.INV(0.75,2)', '0.8164966']],
  't-inv-2t': [['T.INV.2T(0.546449,60)', '0.606533']],
  'confidence-t': [['CONFIDENCE.T(0.05,1,50)', '0.284196855']],
  'chisq-dist': [
    ['CHISQ.DIST(0.5,1,TRUE)', '0.52049988'],
    ['CHISQ.DIST(2,3,FALSE)', '0.20755375'],
  ],
  'chisq-dist-rt': [['CHISQ.DIST.RT(18.307,10)', '0.0500006']],
  'chisq-inv': [
    ['CHISQ.INV(0.93,1)', '3.283020287'],
    ['CHISQ.INV(0.6,2)', '1.832581464'],
  ],
  'chisq-inv-rt': [['CHISQ.INV.RT(0.050001,10)', '18.306973']],
  'f-dist': [
    ['F.DIST(15.2069,6,4,TRUE)', '0.99'],
    ['F.DIST(15.2069,6,4,FALSE)', '0.0012238'],
  ],
  'f-dist-rt': [['F.DIST.RT(15.2068649,6,4)', '0.01']],
  'f-inv': [['F.INV(0.01,6,4)', '0.10930991']],
  'f-inv-rt': [['F.INV.RT(0.01,6,4)', '15.20686']],
  'expon-dist': [
    ['EXPON.DIST(0.2,10,TRUE)', '0.86466472'],
    ['EXPON.DIST(0.2,10,FALSE)', '1.35335283'],
  ],
  'binom-dist': [['BINOM.DIST(6,10,0.5,FALSE)', '0.2050781']],
  'binom-dist-range': [
    ['BINOM.DIST.RANGE(60,0.75,48)', '0.084'],
    ['BINOM.DIST.RANGE(60,0.75,45,50)', '0.524'],
  ],
  'binom-inv': [['BINOM.INV(6,0.5,0.75)', '4']],
  'poisson-dist': [
    ['POISSON.DIST(2,5,TRUE)', '0.124652'],
    ['POISSON.DIST(2,5,FALSE)', '0.084224'],
  ],
  gamma: [
    ['GAMMA(2.5)', '1.329'],
    ['GAMMA(-3.75)', '0.268'],
  ],
  gammaln: [['GAMMALN(4)', '1.791759469']],
  'gammaln-precise': [['GAMMALN.PRECISE(4)', '1.7917595']],
  'gamma-dist': [
    ['GAMMA.DIST(10.00001131,9,2,FALSE)', '0.032639'],
    ['GAMMA.DIST(10.00001131,9,2,TRUE)', '0.068094'],
  ],
  'gamma-inv': [['GAMMA.INV(0.068094,9,2)', '10.0000112']],
  'beta-dist': [
    ['BETA.DIST(2,8,10,TRUE,1,3)', '0.6854706'],
    ['BETA.DIST(2,8,10,FALSE,1,3)', '1.4837646'],
  ],
  'beta-inv': [['BETA.INV(0.685470581,8,10,1,3)', '2']],
  'lognorm-dist': [
    ['LOGNORM.DIST(4,3.5,1.2,TRUE)', '0.0390836'],
    ['LOGNORM.DIST(4,3.5,1.2,FALSE)', '0.0176176'],
  ],
  'lognorm-inv': [['LOGNORM.INV(0.039084,3.5,1.2)', '4.0000252']],
  'weibull-dist': [
    ['WEIBULL.DIST(105,20,100,TRUE)', '0.929581'],
    ['WEIBULL.DIST(105,20,100,FALSE)', '0.035589'],
  ],
  'hypgeom-dist': [
    ['HYPGEOM.DIST(1,4,8,20,TRUE)', '0.4654'],
    ['HYPGEOM.DIST(1,4,8,20,FALSE)', '0.3633'],
  ],
  'negbinom-dist': [
    ['NEGBINOM.DIST(10,5,0.25,TRUE)', '0.3135'],
    ['NEGBINOM.DIST(10,5,0.25,FALSE)', '0.055049'],
  ],
  fisher: [['FISHER(0.75)', '0.9729551']],
  fisherinv: [['FISHERINV(0.972955)', '0.75']],
  permut: [
    ['PERMUT(100,3)', '970200'],
    ['PERMUT(3,2)', '6'],
  ],
  permutationa: [
    ['PERMUTATIONA(3,2)', '9'],
    ['PERMUTATIONA(2,2)', '4'],
  ],
  // The array functions: a range on the page is an array constant here, its rows split by `;`.
  // large-function: A2:B6 holds 3, 4 / 5, 2 / 3, 4 / 5, 6 / 4, 7.
  large: [
    ['LARGE({3,4;5,2;3,4;5,6;4,7},3)', '5'],
    ['LARGE({3,4;5,2;3,4;5,6;4,7},7)', '4'],
  ],
  small: [
    ['SMALL({3,4,5,2,3,4,5,6,4},4)', '4'],
    ['SMALL({1,4,8,3,7,12,54,8,23},2)', '3'],
  ],
  'percentile-inc': [['PERCENTILE.INC({1,3,2,4},0.3)', '1.9']],
  'percentile-exc': [['PERCENTILE.EXC({1,2,3,6,6,6,7,8,9},0.25)', '2.5']],
  'quartile-inc': [['QUARTILE.INC({1,2,4,7,8,9,10,12},1)', '3.5']],
  'quartile-exc': [
    ['QUARTILE.EXC({6,7,15,36,39,40,41,42,43,47,49},1)', '15'],
    ['QUARTILE.EXC({6,7,15,36,39,40,41,42,43,47,49},3)', '43'],
  ],
  'percentrank-inc': [
    ['PERCENTRANK.INC({13,12,11,8,4,3,2,1,1,1},2)', '0.333'],
    ['PERCENTRANK.INC({13,12,11,8,4,3,2,1,1,1},4)', '0.555'],
    ['PERCENTRANK.INC({13,12,11,8,4,3,2,1,1,1},8)', '0.666'],
    ['PERCENTRANK.INC({13,12,11,8,4,3,2,1,1,1},5)', '0.583'],
  ],
  'percentrank-exc': [
    ['PERCENTRANK.EXC({1,2,3,6,6,6,7,8,9},7)', '0.7'],
    ['PERCENTRANK.EXC({1,2,3,6,6,6,7,8,9},5.43)', '0.381'],
    ['PERCENTRANK.EXC({1,2,3,6,6,6,7,8,9},5.43,1)', '0.3'],
  ],
  trimmean: [['TRIMMEAN({4,5,6,7,2,3,4,5,1,2,3},0.2)', '3.777778']],
  prob: [
    ['PROB({0,1,2,3},{0.2,0.3,0.1,0.4},2)', '0.1'],
    ['PROB({0,1,2,3},{0.2,0.3,0.1,0.4},1,3)', '0.8'],
  ],
  correl: [['CORREL({3,2,4,5,6},{9,7,12,15,17})', '0.997054486']],
  pearson: [['PEARSON({9,7,5,3,1},{10,6,1,5,3})', '0.699379']],
  rsq: [['RSQ({2,3,9,1,8,7,5},{6,5,11,7,5,4,4})', '0.05795']],
  slope: [['SLOPE({2,3,9,1,8,7,5},{6,5,11,7,5,4,4})', '0.305556']],
  intercept: [['INTERCEPT({2,3,9,1,8},{6,5,11,7,5})', '0.0483871']],
  steyx: [['STEYX({2,3,9,1,8,7,5},{6,5,11,7,5,4,4})', '3.305719']],
  'covariance-p': [['COVARIANCE.P({3,2,4,5,6},{9,7,12,15,17})', '5.2']],
  'covariance-s': [['COVARIANCE.S({2,4,8},{5,11,12})', '9.666666667']],
  // forecast-and-forecast-linear-functions: one page for both names.
  forecast: [
    ['FORECAST(30,{6,7,9,15,21},{20,28,31,38,40})', '10.607253'],
    ['FORECAST.LINEAR(30,{6,7,9,15,21},{20,28,31,38,40})', '10.607253'],
  ],
  't-test': [['T.TEST({3,4,5,8,9,1,2,4,5},{6,19,3,2,14,4,5,17,1},2,1)', '0.196016']],
  'f-test': [['F.TEST({6,7,9,15,21},{20,28,31,38,40})', '0.648318']],
  // chisq-test-function: actual A3:B5 against expected A9:B11.
  'chisq-test': [['CHISQ.TEST({58,35;11,25;10,23},{45.35,47.65;17.56,18.44;16.09,16.91})', '0.0003082']],
  'z-test': [
    ['Z.TEST({3,6,7,8,6,5,4,2,1,9},4)', '0.090574'],
    ['Z.TEST({3,6,7,8,6,5,4,2,1,9},6)', '0.863043'],
    ['2*MIN(Z.TEST({3,6,7,8,6,5,4,2,1,9},4),1-Z.TEST({3,6,7,8,6,5,4,2,1,9},4))', '0.181148'],
  ],
};

/** The examples whose page shows an error value: [formula, value]. */
const ERROR_EXAMPLES: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  gamma: [
    ['GAMMA(0)', '#NUM!'],
    ['GAMMA(-2)', '#NUM!'],
  ],
  'percentile-exc': [
    ['PERCENTILE.EXC({1,2,3,6,6,6,7,8,9},0)', '#NUM!'],
    ['PERCENTILE.EXC({1,2,3,6,6,6,7,8,9},0.01)', '#NUM!'],
    ['PERCENTILE.EXC({1,2,3,6,6,6,7,8,9},2)', '#NUM!'],
  ],
};

/** Fraction digits the page shows. */
function shownDigits(shown: string): number {
  return shown.split('.')[1]?.length ?? 0;
}

const rows = Object.entries(EXAMPLES).flatMap(([page, examples]) =>
  examples.map(([formula, shown]) => ({ page: `${PAGE}${page}-function`, formula, shown })),
);

describe('statistical functions: Microsoft examples (float)', () => {
  it.each(rows)('$formula = $shown ($page)', ({ formula, shown }) => {
    const result = evaluate(formula, { language: excelFloat });
    if (typeof result !== 'number') throw new TypeError(`${formula} failed: ${String(excelError(result))}`);
    expect(result).toBeCloseTo(Number(shown), shownDigits(shown));
  });

  const errorRows = Object.entries(ERROR_EXAMPLES).flatMap(([page, examples]) =>
    examples.map(([formula, value]) => ({ page: `${PAGE}${page}-function`, formula, value })),
  );
  it.each(errorRows)('$formula = $value ($page)', ({ formula, value }) => {
    const result = evaluate(formula, { language: excelFloat });
    expect(typeof result === 'number' ? result : excelError(result)).toBe(value);
  });
});

/** The function a formula calls: `VAR.S(1, 2)` → `VAR.S`. */
function nameOf(formula: string): string {
  return formula.slice(0, formula.indexOf('('));
}

describe('statistical functions: Microsoft examples in the exact domains', () => {
  const decimalRows = rows.filter(({ formula }) => nameOf(formula) in statisticalDecimal);
  const rationalRows = rows.filter(({ formula }) => nameOf(formula) in statisticalRational);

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

  it('runs the exact set in both exact domains', () => {
    expect(decimalRows.length).toBeGreaterThan(rationalRows.length);
    expect(rationalRows.map(({ formula }) => nameOf(formula))).toContain('VAR.S');
  });
});
