/**
 * The list functions (`number1, [number2], …`) take array constants in every
 * value position, in every category and domain, as Excel does: SUM({1,2,3})
 * is SUM(1,2,3). Inside an array, TRUE and FALSE follow each function's
 * documented rule; a TRUE typed outside braces still counts as 1.
 */
import { isFailure } from '@arki/failure';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluate as evaluateDecimal } from '../decimal.js';
import { evaluate } from '../float.js';
import { evaluate as evaluateRational } from '../rational.js';
import { compatibilityNames } from './compatibility/names.js';
import { excel as excelDecimal } from './decimal.js';
import { financialNames } from './financial/names.js';
import { excel as excelFloat } from './float.js';
import { excelDomains, excelError } from './index.js';
import { mathTrigNames } from './math-trig/names.js';
import { excel as excelRational } from './rational.js';
import { statisticalNames } from './statistical/names.js';

/** The number, or the Excel error value of a failed float evaluation. */
function cell(formula: string): number | string | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

function decimalCell(formula: string): string | undefined {
  const result = evaluateDecimal(formula, { language: excelDecimal, scale: 20, rounding: 'halfEven' });
  return isFailure(result) ? (excelError(result) ?? result.code) : result.toString();
}

function rationalCell(formula: string): string | undefined {
  const result = evaluateRational(formula, { language: excelRational });
  return isFailure(result) ? (excelError(result) ?? result.code) : result.toString();
}

/** The formula's result in each domain that has `name`, keyed by domain. */
function everyDomain(name: string, formula: string): Record<string, unknown> {
  const results: Record<string, unknown> = {};
  for (const domain of excelDomains(name)) {
    if (domain === 'float') results[domain] = cell(formula);
    if (domain === 'decimal') results[domain] = decimalCell(formula);
    if (domain === 'rational') results[domain] = rationalCell(formula);
  }
  return results;
}

/** Every function whose definition takes arrays from some position on, SUMPRODUCT aside (its arrays pair up). */
const LISTS = Object.entries({ ...mathTrigNames, ...statisticalNames, ...financialNames, ...compatibilityNames })
  .filter(([name, entry]) => 'arrayArguments' in entry && 'from' in entry.arrayArguments && name !== 'SUMPRODUCT')
  .map(([name]) => name);

/** NPV's first argument is the rate; its values follow. */
function call(name: string, values: string): string {
  return name === 'NPV' ? `NPV(0.1, ${values})` : `${name}(${values})`;
}

const value = fc.integer({ min: -8, max: 24 }).map(n => n / 4);

describe('the list functions', () => {
  it('are every number1, [number2], … function of the math-trig, statistical, financial and compatibility pages', () => {
    const expected = [
      'SUM PRODUCT SUMSQ GCD LCM MULTINOMIAL',
      'AVERAGE AVERAGEA MEDIAN MAX MAXA MIN MINA MODE.SNGL COUNT COUNTA',
      'VAR.S VAR.P VARA VARPA STDEV.S STDEV.P STDEVA STDEVPA AVEDEV DEVSQ GEOMEAN HARMEAN SKEW SKEW.P KURT',
      'NPV',
      'STDEV STDEVP VAR VARP MODE',
    ].flatMap(names => names.split(' '));
    expect(LISTS.toSorted()).toEqual(expected.toSorted());
  });

  it.each(LISTS)('%s reads an array constant as its values, row by row, in every domain', async name => {
    await fc.assert(
      fc.property(fc.array(value, { minLength: 5, maxLength: 5 }), ([a, b, c, d, e]) => {
        const typed = everyDomain(name, call(name, `${a}, ${b}, ${c}, ${d}, ${e}`));
        // One row, mixed with typed values and a column, and two dimensions: the same five values.
        expect(everyDomain(name, call(name, `{${a},${b},${c},${d},${e}}`))).toEqual(typed);
        expect(everyDomain(name, call(name, `{${a},${b}}, ${c}, {${d};${e}}`))).toEqual(typed);
        expect(everyDomain(name, call(name, `{${a},${b};${c},${d}}, ${e}`))).toEqual(typed);
      }),
      { numRuns: 25 },
    );
  });

  it('SUM({1,2,3}) is 6, the live calculator case', () => {
    expect(everyDomain('SUM', 'SUM({1,2,3})')).toEqual({ float: 6, decimal: '6', rational: '6' });
    expect(everyDomain('SUM', 'SUM({1,2},3,{4;5})')).toEqual({ float: 15, decimal: '15', rational: '15' });
    expect(everyDomain('AVERAGE', 'AVERAGE({1,2;3,4})')).toEqual({ float: 2.5, decimal: '2.5', rational: '5/2' });
  });
});

describe('TRUE and FALSE inside an array follow each function’s documented rule', () => {
  it('SUM, PRODUCT, SUMSQ ignore them ("logical values … in the array or reference are ignored")', () => {
    // A TRUE typed outside braces is still 1.
    expect(everyDomain('SUM', 'SUM({1,TRUE;FALSE,2}, TRUE)')).toEqual({ float: 4, decimal: '4', rational: '4' });
    expect(everyDomain('SUMSQ', 'SUMSQ({3,TRUE}, 2)')).toEqual({ float: 13, decimal: '13', rational: '13' });
    expect(everyDomain('PRODUCT', 'PRODUCT({2,FALSE}, 3)')).toEqual({ float: 6, decimal: '6', rational: '6' });
    // No number left: Excel's PRODUCT is 0, not the empty product 1.
    expect(everyDomain('PRODUCT', 'PRODUCT({TRUE,FALSE})')).toEqual({ float: 0, decimal: '0', rational: '0' });
    expect(everyDomain('SUM', 'SUM({TRUE})')).toEqual({ float: 0, decimal: '0', rational: '0' });
  });

  it('GCD, LCM and MULTINOMIAL take numbers only ("If any argument is nonnumeric, … #VALUE!")', () => {
    for (const formula of ['GCD({12,TRUE})', 'LCM({4;FALSE}, 6)', 'MULTINOMIAL({2,TRUE})']) {
      expect(cell(formula), formula).toBe('#VALUE!');
      expect(decimalCell(formula), formula).toBe('#VALUE!');
      expect(rationalCell(formula), formula).toBe('#VALUE!');
    }
    expect(everyDomain('GCD', 'GCD({12,18}, 24)')).toEqual({ float: 6, decimal: '6', rational: '6' });
    expect(everyDomain('LCM', 'LCM({4;6})')).toEqual({ float: 12, decimal: '12', rational: '12' });
    // 9! / (2!·3!·4!)
    expect(everyDomain('MULTINOMIAL', 'MULTINOMIAL({2,3}, 4)')).toEqual({
      float: 1260,
      decimal: '1260',
      rational: '1260',
    });
    // A TRUE typed outside braces is 1, as before.
    expect(cell('GCD(TRUE, 4)')).toBe(1);
  });

  it('the plain statistics ignore them; no number left is the function’s own error', () => {
    expect(everyDomain('AVERAGE', 'AVERAGE({1,2,TRUE}, 3)')).toEqual({ float: 2, decimal: '2', rational: '2' });
    expect(everyDomain('MAX', 'MAX({-1,TRUE})')).toEqual({ float: -1, decimal: '-1', rational: '-1' });
    expect(everyDomain('MIN', 'MIN({5,FALSE})')).toEqual({ float: 5, decimal: '5', rational: '5' });
    // "If the arguments contain no numbers, MAX returns 0."
    expect(everyDomain('MAX', 'MAX({TRUE})')).toEqual({ float: 0, decimal: '0', rational: '0' });
    expect(everyDomain('MIN', 'MIN({TRUE})')).toEqual({ float: 0, decimal: '0', rational: '0' });
    // COUNT counts the numbers in an array, and a TRUE typed into the list.
    expect(everyDomain('COUNT', 'COUNT({1,TRUE,FALSE}, TRUE)')).toEqual({ float: 2, decimal: '2', rational: '2' });
    expect(everyDomain('VAR.S', 'VAR.S({1,3,TRUE})')).toEqual({ float: 2, decimal: '2', rational: '2' });
    expect(everyDomain('MODE.SNGL', 'MODE.SNGL({2,TRUE,TRUE,2})')).toEqual({ float: 2, decimal: '2', rational: '2' });
    expect(everyDomain('AVERAGE', 'AVERAGE({TRUE})')).toEqual({
      float: '#DIV/0!',
      decimal: '#DIV/0!',
      rational: '#DIV/0!',
    });
    expect(everyDomain('MEDIAN', 'MEDIAN({FALSE})')).toEqual({ float: '#NUM!', decimal: '#NUM!', rational: '#NUM!' });
    expect(everyDomain('MODE.SNGL', 'MODE.SNGL({TRUE})')).toEqual({ float: '#N/A', decimal: '#N/A', rational: '#N/A' });
    expect(cell('STDEV.S({TRUE,FALSE})')).toBe('#DIV/0!');
    expect(cell('GEOMEAN({TRUE})')).toBe('#NUM!');
  });

  it('the A variants count TRUE as 1 and FALSE as 0 ("Arguments that contain TRUE evaluate as 1")', () => {
    expect(everyDomain('AVERAGEA', 'AVERAGEA({1,TRUE,FALSE})')).toEqual({
      float: 2 / 3,
      decimal: '0.66666666666666666667',
      rational: '2/3',
    });
    expect(everyDomain('MAXA', 'MAXA({-1,TRUE})')).toEqual({ float: 1, decimal: '1', rational: '1' });
    expect(everyDomain('MINA', 'MINA({2,FALSE})')).toEqual({ float: 0, decimal: '0', rational: '0' });
    // VARA of 1, 3, 1: mean 5/3, squared deviations 24/9, over 2.
    expect(everyDomain('VARA', 'VARA({1,3,TRUE})')).toEqual({
      float: cell('VARA(1, 3, 1)'),
      decimal: '1.33333333333333333333',
      rational: '4/3',
    });
    expect(cell('STDEVPA({TRUE,FALSE})')).toBe(0.5);
    // COUNTA counts every value that is not empty, TRUE and FALSE included.
    expect(everyDomain('COUNTA', 'COUNTA({1,TRUE,FALSE})')).toEqual({ float: 3, decimal: '3', rational: '3' });
  });

  it('NPV ignores them among its values', () => {
    expect(cell('NPV(0.1, {TRUE,110})')).toBeCloseTo(100, 12);
    expect(decimalCell('NPV(0.1, {110;FALSE})')).toBe('100');
  });
});

describe('Microsoft’s examples, with the values as an array constant', () => {
  it('NPV example 1 (https://support.microsoft.com/en-us/office/npv-function-8672cb67-2576-4d07-b67b-ac28acf2a568)', () => {
    expect(cell('NPV(0.1, {-10000,3000,4200,6800})')).toBeCloseTo(1188.44, 2);
    expect(cell('NPV(0.1, {-10000,3000;4200,6800})')).toBe(cell('NPV(0.1, -10000, 3000, 4200, 6800)'));
    expect(decimalCell('ROUND(NPV(0.1, {-10000,3000}, 4200, {6800}), 2)')).toBe('1188.44');
  });

  it('STDEV.P / STDEV.S sample (https://support.microsoft.com/en-us/office/stdev-s-function-7d69cf97-0c1f-4acf-be27-f3e83904cc23)', () => {
    // The ten breaking strengths of Microsoft's STDEV.S example.
    expect(cell('STDEV.S({1345,1301,1368,1322,1310,1370,1318,1350,1303,1299})')).toBeCloseTo(27.46391572, 8);
  });
});

describe('an old name keeps its twin’s list and names itself', () => {
  it('STDEV, VAR and MODE read arrays as STDEV.S, VAR.S and MODE.SNGL do; their errors name the old function', () => {
    expect(cell('STDEV({2,4;4,4}, 5, {5,7,9})')).toBe(cell('STDEV.S(2,4,4,4,5,5,7,9)'));
    expect(rationalCell('VARP({2,4;4,4}, 5, {5,7,9})')).toBe('4');
    const failure = evaluate('STDEV({TRUE})', { language: excelFloat });
    expect(isFailure(failure) && failure.cause instanceof Error && failure.cause.message).toBe(
      '#DIV/0! STDEV needs a number; TRUE and FALSE in an array are ignored',
    );
  });
});
