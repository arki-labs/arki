/**
 * The statistical functions that take array constants: each Excel rule in a
 * test (how k is rounded, which data shape is an error, what each error value
 * is), then the properties that tie them together (RSQ is PEARSON², CORREL is
 * PEARSON), and the exact domains (Decimal equals Rational, one rounding of
 * a root, `not-in-domain` for the tests on distributions).
 */
import { isFailure } from '@arki/failure';
import type { RoundingMode } from '@arki/math/rounding';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { compile as compileRational, evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import type { ExcelErrorValue } from '../index.js';
import { excelDomains, excelError } from '../index.js';
import { excel as excelRational } from '../rational.js';

/** The number, or the Excel error value a failed float evaluation shows. */
function cell(formula: string): number | ExcelErrorValue | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

function decimalCell(formula: string, scale = 20, rounding: RoundingMode = 'halfEven'): string | undefined {
  const result = evaluateDecimal(formula, { language: excelDecimal, scale, rounding });
  return isFailure(result) ? (excelError(result) ?? result.code) : result.toString();
}

function rationalCell(formula: string): string | undefined {
  const result = evaluateRational(formula, { language: excelRational });
  return isFailure(result) ? (excelError(result) ?? result.code) : result.toString();
}

/** The formula compiled in Decimal at scale 4. */
function compiled(formula: string) {
  return compileDecimal(parseText(formula, { language: excelDecimal }), {
    language: excelDecimal,
    scale: 4,
    rounding: 'halfEven',
  });
}

/** An array constant of the values: `{1,2.5,-3}`. */
function array(values: readonly number[]): string {
  return `{${values.join(',')}}`;
}

/** Quarters from -10 to 10: exact in every domain, with ties. */
const quarter = fc.integer({ min: -40, max: 40 }).map(n => n / 4);
const data = fc.array(quarter, { minLength: 1, maxLength: 9 });
const pairs = fc
  .integer({ min: 2, max: 9 })
  .chain(n => {
    const sample = fc.array(quarter, { minLength: n, maxLength: n });
    return fc.tuple(sample, sample);
  });

describe('arrays reach only the arguments that take them', () => {
  it('a scalar in an array position is a 1×1 array, as Excel reads it', () => {
    expect(cell('LARGE(5, 1)')).toBe(5);
    expect(cell('PERCENTILE.INC(7, 0.4)')).toBe(7);
    expect(cell('CORREL(5, 6)')).toBe('#DIV/0!');
  });

  it('an array where a scalar goes is #VALUE!, in every domain', () => {
    for (const formula of ['LARGE({1,2}, {1})', 'FORECAST({1,2}, {1,2}, {3,4})', 'ROUND({1,2}, 0)']) {
      expect(cell(formula), formula).toBe('#VALUE!');
      expect(decimalCell(formula), formula).toBe('#VALUE!');
      expect(rationalCell(formula), formula).toBe('#VALUE!');
    }
  });

  it('a row array and a two-dimensional array hold their values row by row', () => {
    expect(cell('SMALL({5,1;4,2;3,6}, 2)')).toBe(2);
    expect(cell('PERCENTILE.INC({1;2;3;4}, 0.5)')).toBe(2.5);
  });
});

describe('LARGE and SMALL', () => {
  it('LARGE rounds k up and SMALL rounds it down, so LARGE(a, k) is SMALL(a, n + 1 - k)', () => {
    expect(cell('LARGE({1,2,3,4}, 1.5)')).toBe(3);
    expect(cell('LARGE({1,2,3,4}, 0.5)')).toBe(4);
    expect(cell('SMALL({1,2,3,4}, 1.5)')).toBe(1);
    expect(cell('SMALL({1,2,3,4}, 4.9)')).toBe(4);
    expect(rationalCell('LARGE({1,2,3,4}, 1.5)')).toBe('3');
    expect(rationalCell('SMALL({1,2,3,4}, 4.9)')).toBe('4');
  });

  it('k below 1 or above the count is #NUM!, in every domain', () => {
    for (const formula of ['LARGE({1,2,3}, 0)', 'LARGE({1,2,3}, 3.5)', 'SMALL({1,2,3}, 0.9)', 'SMALL({1,2,3}, 4)']) {
      expect(cell(formula), formula).toBe('#NUM!');
      expect(decimalCell(formula), formula).toBe('#NUM!');
      expect(rationalCell(formula), formula).toBe('#NUM!');
    }
  });

  it('LARGE(a, 1) is MAX and SMALL(a, 1) is MIN; LARGE(a, k) is SMALL(a, n + 1 - k)', async () => {
    await fc.assert(
      fc.property(data, fc.integer({ min: 1, max: 9 }), (values, k) => {
        const text = array(values);
        expect(cell(`LARGE(${text}, 1)`)).toBe(Math.max(...values));
        expect(cell(`SMALL(${text}, 1)`)).toBe(Math.min(...values));
        expect(cell(`LARGE(${text}, ${k})`)).toBe(cell(`SMALL(${text}, ${values.length + 1 - k})`));
      }),
    );
  });

  it('Decimal returns the value itself, its digits kept', () => {
    expect(decimalCell('LARGE({1.50, 2.25, 0.125}, 2)')).toBe('1.50');
  });
});

describe('percentiles and quartiles', () => {
  it('PERCENTILE.INC takes k from 0 to 1; PERCENTILE.EXC needs k(n + 1) inside the data', () => {
    expect(cell('PERCENTILE.INC({1,2,3}, 0)')).toBe(1);
    expect(cell('PERCENTILE.INC({1,2,3}, 1)')).toBe(3);
    expect(cell('PERCENTILE.INC({1,2,3}, -0.1)')).toBe('#NUM!');
    expect(cell('PERCENTILE.INC({1,2,3}, 1.1)')).toBe('#NUM!');
    // n = 3: k from 1/4 to 3/4.
    expect(cell('PERCENTILE.EXC({1,2,3}, 0.25)')).toBe(1);
    expect(cell('PERCENTILE.EXC({1,2,3}, 0.75)')).toBe(3);
    expect(cell('PERCENTILE.EXC({1,2,3}, 0.24)')).toBe('#NUM!');
    expect(cell('PERCENTILE.EXC({1,2,3}, 0.76)')).toBe('#NUM!');
    expect(rationalCell('PERCENTILE.EXC({1,2,3}, 0.24)')).toBe('#NUM!');
    expect(rationalCell('PERCENTILE.EXC({1,2,3}, 0.76)')).toBe('#NUM!');
  });

  it('interpolate between neighbours: .INC at k(n - 1), .EXC at k(n + 1) - 1', () => {
    expect(rationalCell('PERCENTILE.INC({10,20,30,40}, 0.5)')).toBe('25');
    expect(rationalCell('PERCENTILE.INC({10,20,30,40}, 0.1)')).toBe('13');
    expect(rationalCell('PERCENTILE.EXC({10,20,30,40}, 0.3)')).toBe('15');
  });

  it('QUARTILE truncates quart: .INC takes 0 to 4, .EXC 1 to 3', () => {
    expect(cell('QUARTILE.INC({1,2,4,7,8,9,10,12}, 1.9)')).toBe(cell('QUARTILE.INC({1,2,4,7,8,9,10,12}, 1)'));
    expect(cell('QUARTILE.INC({1,2,3}, -0.5)')).toBe(1);
    expect(cell('QUARTILE.INC({1,2,3}, 5)')).toBe('#NUM!');
    expect(cell('QUARTILE.EXC({1,2,3,4,5,6,7}, 0)')).toBe('#NUM!');
    expect(cell('QUARTILE.EXC({1,2,3,4,5,6,7}, 4)')).toBe('#NUM!');
    expect(rationalCell('QUARTILE.EXC({1,2,3,4,5,6,7}, 3.99)')).toBe('6');
  });

  it('QUARTILE.INC 0, 2 and 4 are MIN, MEDIAN and MAX', async () => {
    await fc.assert(
      fc.property(data, values => {
        const text = array(values);
        expect(cell(`QUARTILE.INC(${text}, 0)`)).toBe(cell(`MIN(${values.join(',')})`));
        expect(cell(`QUARTILE.INC(${text}, 2)`)).toBe(cell(`MEDIAN(${values.join(',')})`));
        expect(cell(`QUARTILE.INC(${text}, 4)`)).toBe(cell(`MAX(${values.join(',')})`));
      }),
    );
  });
});

describe('PERCENTRANK', () => {
  it('cuts the rank to significance decimals, never rounding up', () => {
    // 5/9 = 0.5555…
    expect(cell('PERCENTRANK.INC({1,2,3,4,5,6,7,8,9,10}, 6)')).toBe(0.555);
    expect(cell('PERCENTRANK.INC({1,2,3,4,5,6,7,8,9,10}, 6, 1)')).toBe(0.5);
    expect(cell('PERCENTRANK.INC({1,2,3,4,5,6,7,8,9,10}, 6, 5)')).toBe(0.55555);
    expect(rationalCell('PERCENTRANK.INC({1,2,3,4,5,6,7,8,9,10}, 6, 5)')).toBe('11111/20000');
  });

  it('reads the cut at 15 digits, as Excel holds a double', () => {
    // 0.29 × 100 is 28.999999999999996 in a double; the rank is 0.29.
    const values = Array.from({ length: 101 }, (_, i) => i);
    expect(cell(`PERCENTRANK.INC(${array(values)}, 29, 2)`)).toBe(0.29);
  });

  it('.INC runs from 0 at the minimum to 1 at the maximum; .EXC from 1/(n + 1) to n/(n + 1)', () => {
    expect(cell('PERCENTRANK.INC({4,1,3}, 1)')).toBe(0);
    expect(cell('PERCENTRANK.INC({4,1,3}, 4)')).toBe(1);
    expect(cell('PERCENTRANK.EXC({4,1,3}, 1)')).toBe(0.25);
    expect(cell('PERCENTRANK.EXC({4,1,3}, 4)')).toBe(0.75);
    expect(cell('PERCENTRANK.INC({5}, 5)')).toBe(1);
  });

  it('a repeated value ranks at its first place', () => {
    expect(rationalCell('PERCENTRANK.INC({1,2,2,2,3}, 2)')).toBe('1/4');
    expect(rationalCell('PERCENTRANK.EXC({1,2,2,2,3}, 2)')).toBe('333/1000');
  });

  it('x outside the data is #N/A; significance below 1 is #NUM!', () => {
    for (const formula of ['PERCENTRANK.INC({1,2,3}, 0.5)', 'PERCENTRANK.EXC({1,2,3}, 3.5)']) {
      expect(cell(formula), formula).toBe('#N/A');
      expect(rationalCell(formula), formula).toBe('#N/A');
    }
    expect(cell('PERCENTRANK.INC({1,2,3}, 2, 0.9)')).toBe('#NUM!');
    expect(decimalCell('PERCENTRANK.INC({1,2,3}, 2, 0)')).toBe('#NUM!');
  });

  it('more decimals than the digits budget is a limit, not a value', () => {
    const result = evaluateRational('PERCENTRANK.INC({1,2,3}, 2.5, 100000)', { language: excelRational });
    expect(result).toMatchObject({ code: 'expr.over_budget' });
  });

  it('undoes PERCENTILE.INC on distinct data: the rank of the k-th value is k/(n - 1), cut', async () => {
    await fc.assert(
      fc.property(fc.uniqueArray(quarter, { minLength: 2, maxLength: 9 }), fc.nat(8), (values, pick) => {
        const sorted = values.toSorted((a, b) => a - b);
        const index = pick % sorted.length;
        const rank = cell(`PERCENTRANK.INC(${array(values)}, ${sorted[index]}, 6)`);
        expect(rank).toBe(Math.floor(Number(((index / (sorted.length - 1)) * 1e6).toPrecision(15))) / 1e6);
      }),
    );
  });
});

describe('TRIMMEAN', () => {
  it('drops floor(n × percent) values, rounded down to even, half from each end', () => {
    // n = 10, 15%: 1.5 values rounds to 0 dropped.
    expect(cell('TRIMMEAN({1,2,3,4,5,6,7,8,9,100}, 0.15)')).toBe(14.5);
    // 20%: 2 dropped, one from each end.
    expect(cell('TRIMMEAN({1,2,3,4,5,6,7,8,9,100}, 0.2)')).toBe(5.5);
    expect(cell('TRIMMEAN({1,2,3}, 0)')).toBe(2);
  });

  it('reads n × percent at 15 digits: 0.58 × 100 is 58 values, not 57.99999999999999', () => {
    const squares = array(Array.from({ length: 100 }, (_, i) => (i + 1) ** 2));
    // 58 dropped, 29 from each end: the mean of 30² … 71² (57 would drop 28 from each end: 2711.5).
    expect(cell(`TRIMMEAN(${squares}, 0.58)`)).toBeCloseTo(113_281 / 42, 10);
    expect(rationalCell(`TRIMMEAN(${squares}, 0.58)`)).toBe('16183/6');
  });

  it('percent outside 0 to 1, or one that drops every value, is #NUM!', () => {
    expect(cell('TRIMMEAN({1,2,3}, -0.1)')).toBe('#NUM!');
    expect(cell('TRIMMEAN({1,2,3}, 1.1)')).toBe('#NUM!');
    expect(cell('TRIMMEAN({1,2,3,4}, 1)')).toBe('#NUM!');
    expect(cell('TRIMMEAN({1,2,3}, 1)')).toBe(2);
  });
});

describe('PROB', () => {
  it('sums the probabilities of the values from lower to upper; one limit is the value itself', () => {
    expect(rationalCell('PROB({0,1,2,3}, {0.2,0.3,0.1,0.4}, 1, 2)')).toBe('2/5');
    expect(rationalCell('PROB({0,1,2,3}, {0.2,0.3,0.1,0.4}, 1.5)')).toBe('0');
    expect(rationalCell('PROB({0,1,2,3}, {0.2,0.3,0.1,0.4}, 3, 1)')).toBe('0');
  });

  it('probabilities must be above 0, at most 1 and sum to 1 (#NUM!); counts must match (#N/A)', () => {
    expect(cell('PROB({0,1,2}, {0,0.5,0.5}, 1)')).toBe('#NUM!');
    expect(cell('PROB({0,1}, {1.5,-0.5}, 1)')).toBe('#NUM!');
    expect(cell('PROB({0,1}, {0.5,0.4}, 1)')).toBe('#NUM!');
    expect(rationalCell('PROB({0,1}, {0.5,0.4}, 1)')).toBe('#NUM!');
    expect(cell('PROB({0,1,2}, {0.5,0.5}, 1)')).toBe('#N/A');
  });

  it('reads the float sum at 15 digits: ten tenths sum to 1', () => {
    const tenths = array(Array.from({ length: 10 }, () => 0.1));
    const xs = array(Array.from({ length: 10 }, (_, i) => i));
    expect(cell(`PROB(${xs}, ${tenths}, 0, 4)`)).toBeCloseTo(0.5, 15);
  });
});

describe('paired data: CORREL, PEARSON, RSQ, SLOPE, INTERCEPT, STEYX, COVARIANCE, FORECAST', () => {
  const twoArrays = ['CORREL', 'PEARSON', 'RSQ', 'SLOPE', 'INTERCEPT', 'STEYX', 'COVARIANCE.P', 'COVARIANCE.S'];

  it('arrays of different counts are #N/A, in every domain', () => {
    for (const name of twoArrays) {
      expect(cell(`${name}({1,2,3}, {1,2})`), name).toBe('#N/A');
      expect(decimalCell(`${name}({1,2,3}, {1,2})`), name).toBe('#N/A');
    }
    expect(cell('FORECAST(1, {1,2,3}, {1,2})')).toBe('#N/A');
    expect(rationalCell('SLOPE({1,2,3}, {1,2})')).toBe('#N/A');
  });

  it('data with no spread is #DIV/0!', () => {
    expect(cell('CORREL({1,1,1}, {1,2,3})')).toBe('#DIV/0!');
    expect(cell('PEARSON({1,2,3}, {4,4,4})')).toBe('#DIV/0!');
    expect(cell('RSQ({1}, {2})')).toBe('#DIV/0!');
    expect(cell('SLOPE({1,2,3}, {5,5,5})')).toBe('#DIV/0!');
    expect(cell('INTERCEPT({1,2,3}, {5,5,5})')).toBe('#DIV/0!');
    expect(cell('FORECAST(4, {1,2,3}, {5,5,5})')).toBe('#DIV/0!');
    expect(cell('STEYX({1,2}, {3,4})')).toBe('#DIV/0!');
    expect(cell('COVARIANCE.S({1}, {2})')).toBe('#DIV/0!');
    expect(rationalCell('SLOPE({1,2,3}, {5,5,5})')).toBe('#DIV/0!');
  });

  it('a constant known_y is a flat line, not an error', () => {
    expect(cell('SLOPE({4,4,4}, {1,2,3})')).toBe(0);
    expect(cell('INTERCEPT({4,4,4}, {1,2,3})')).toBe(4);
    expect(cell('COVARIANCE.P({1}, {2})')).toBe(0);
  });

  it('use the printed formula r = Sxy / √(Sxx·Syy): a perfect line is exactly 1 or -1', () => {
    expect(cell('CORREL({1,2,3}, {3,2,1})')).toBe(-1);
    expect(cell('RSQ({1,2,3}, {3,2,1})')).toBe(1);
    expect(cell('STEYX({1,2,3}, {2,4,6})')).toBe(0);
  });

  it('RSQ is PEARSON², CORREL is PEARSON, and both are symmetric', async () => {
    await fc.assert(
      fc.property(pairs, ([first, second]) => {
        const [a, b] = [array(first), array(second)];
        const r = cell(`PEARSON(${a}, ${b})`);
        expect(cell(`CORREL(${a}, ${b})`)).toBe(r);
        expect(cell(`CORREL(${b}, ${a})`)).toBe(r);
        expect(cell(`RSQ(${a}, ${b})`)).toBe(typeof r === 'number' ? r * r : r);
      }),
    );
  });

  it('FORECAST is INTERCEPT + SLOPE × x, and the line passes through the means', async () => {
    await fc.assert(
      fc.property(pairs, quarter, ([ys, xs], x) => {
        const [y, known] = [array(ys), array(xs)];
        const value = cell(`FORECAST(${x}, ${y}, ${known})`);
        const slope = cell(`SLOPE(${y}, ${known})`);
        if (typeof slope !== 'number') {
          expect(value).toBe(slope);
          return;
        }
        expect(value).toBeCloseTo(Number(cell(`INTERCEPT(${y}, ${known})`)) + slope * x, 9);
        expect(cell(`FORECAST.LINEAR(${x}, ${y}, ${known})`)).toBe(value);
        expect(rationalCell(`FORECAST(AVERAGE(${xs.join(',')}), ${y}, ${known})`)).toBe(
          rationalCell(`AVERAGE(${ys.join(',')})`),
        );
      }),
    );
  });
});

describe('the tests: T.TEST, F.TEST, CHISQ.TEST, Z.TEST', () => {
  const a = '{3,4,5,8,9,1,2,4,5}';
  const b = '{6,19,3,2,14,4,5,17,1}';

  it('T.TEST truncates tails and type; other values are #NUM!', () => {
    expect(cell(`T.TEST(${a}, ${b}, 2.9, 1.5)`)).toBe(cell(`T.TEST(${a}, ${b}, 2, 1)`));
    expect(cell(`T.TEST(${a}, ${b}, 3, 1)`)).toBe('#NUM!');
    expect(cell(`T.TEST(${a}, ${b}, 0, 1)`)).toBe('#NUM!');
    expect(cell(`T.TEST(${a}, ${b}, 2, 4)`)).toBe('#NUM!');
    expect(cell(`T.TEST(${a}, ${b}, 2, 0)`)).toBe('#NUM!');
  });

  it('T.TEST two tails is twice one tail, for each type', () => {
    for (const type of [1, 2, 3]) {
      const oneTail = Number(cell(`T.TEST(${a}, ${b}, 1, ${type})`));
      expect(cell(`T.TEST(${a}, ${b}, 2, ${type})`)).toBeCloseTo(2 * oneTail, 14);
    }
  });

  it('T.TEST types 2 and 3 take samples of different counts; the paired type needs one count (#N/A)', () => {
    expect(cell('T.TEST({1,2,3,4}, {2,3,5}, 2, 1)')).toBe('#N/A');
    // Equal variance: t = 0.78471, 5 degrees of freedom. Welch: t = 0.76249, Satterthwaite's 3.95931 degrees.
    // Both p-values checked by integrating the t density numerically.
    expect(cell('T.TEST({1,2,3,4}, {2,3,5}, 2, 2)')).toBeCloseTo(0.46815684083, 10);
    expect(cell('T.TEST({1,2,3,4}, {2,3,5}, 2, 3)')).toBeCloseTo(0.48866020279, 10);
  });

  it('a sample below 2 values or with no spread is #DIV/0!', () => {
    expect(cell('T.TEST({1}, {2,3}, 2, 2)')).toBe('#DIV/0!');
    expect(cell('T.TEST({1,2}, {3,4}, 2, 1)')).toBe('#DIV/0!');
    expect(cell('T.TEST({1,1}, {3,3}, 2, 3)')).toBe('#DIV/0!');
    expect(cell('F.TEST({1}, {2,3})')).toBe('#DIV/0!');
    expect(cell('F.TEST({1,1,1}, {2,3})')).toBe('#DIV/0!');
    expect(cell('Z.TEST({4}, 3)')).toBe('#DIV/0!');
  });

  it('F.TEST is two-tailed, so the order of the arrays does not matter', async () => {
    await fc.assert(
      fc.property(pairs, ([first, second]) => {
        const forward = cell(`F.TEST(${array(first)}, ${array(second)})`);
        const backward = cell(`F.TEST(${array(second)}, ${array(first)})`);
        if (typeof forward === 'number') expect(backward).toBeCloseTo(forward, 12);
        else expect(backward).toBe(forward);
      }),
    );
  });

  it('CHISQ.TEST: one shape (#N/A otherwise), more than one value, no expected 0 (#DIV/0!)', () => {
    expect(cell('CHISQ.TEST({1,2;3,4}, {1,2,3,4})')).toBe('#N/A');
    expect(cell('CHISQ.TEST({5}, {5})')).toBe('#N/A');
    expect(cell('CHISQ.TEST({1,2}, {0,3})')).toBe('#DIV/0!');
    expect(cell('CHISQ.TEST({1,2}, {-1,3})')).toBe('#NUM!');
  });

  it('CHISQ.TEST degrees of freedom: n - 1 for one row or column, (r - 1)(c - 1) for a table', () => {
    // χ² = 0.5 + 0.5 = 1 in each case below.
    expect(cell('CHISQ.TEST({3,5,4}, {4,4,4})')).toBe(cell('CHISQ.DIST.RT(0.5, 2)'));
    expect(cell('CHISQ.TEST({3;5;4}, {4;4;4})')).toBe(cell('CHISQ.DIST.RT(0.5, 2)'));
    expect(cell('CHISQ.TEST({3,5;5,3;4,4}, {4,4;4,4;4,4})')).toBe(cell('CHISQ.DIST.RT(1, 2)'));
  });

  it('Z.TEST with sigma is 1 - NORM.S.DIST((x̄ - μ0) / (σ/√n)); sigma must be above 0', () => {
    expect(cell('Z.TEST({1,2,3,4}, 2, 2)')).toBeCloseTo(1 - Number(cell('NORM.S.DIST(0.5, TRUE)')), 15);
    expect(cell('Z.TEST({1,2,3,4}, 2, 0)')).toBe('#NUM!');
    expect(cell('Z.TEST({1,2,3,4}, 2, -1)')).toBe('#NUM!');
  });
});

describe('TRUE and FALSE inside an array are not numbers', () => {
  // Microsoft: "If an array or reference argument contains text, logical values, or empty cells, those values
  // are ignored." A paired function drops the pair; a typed scalar TRUE still counts as 1.
  it.each([
    ['LARGE({1,TRUE,3}, 2)', 'LARGE({1,3}, 2)'],
    ['SMALL({FALSE,4,3}, 1)', 'SMALL({4,3}, 1)'],
    ['PERCENTILE.INC({1,TRUE,3}, 0.5)', 'PERCENTILE.INC({1,3}, 0.5)'],
    ['PERCENTILE.EXC({1,2,TRUE,3}, 0.5)', 'PERCENTILE.EXC({1,2,3}, 0.5)'],
    ['QUARTILE.INC({FALSE,1,2,3,4,5}, 1)', 'QUARTILE.INC({1,2,3,4,5}, 1)'],
    ['QUARTILE.EXC({1,2,3,TRUE,4,5,6,7}, 1)', 'QUARTILE.EXC({1,2,3,4,5,6,7}, 1)'],
    ['PERCENTRANK.INC({1,TRUE,3}, 2)', 'PERCENTRANK.INC({1,3}, 2)'],
    ['PERCENTRANK.EXC({1,FALSE,3}, 2)', 'PERCENTRANK.EXC({1,3}, 2)'],
    ['TRIMMEAN({1,TRUE,3,10}, 0)', 'TRIMMEAN({1,3,10}, 0)'],
    ['PROB({0,TRUE,2}, {0.5,0.2,0.5}, 0, 2)', 'PROB({0,2}, {0.5,0.5}, 0, 2)'],
    ['Z.TEST({1,TRUE,3,4}, 2)', 'Z.TEST({1,3,4}, 2)'],
    ['CORREL({1,TRUE,3,4}, {2,5,6,9})', 'CORREL({1,3,4}, {2,6,9})'],
    ['PEARSON({1,3,4,5}, {2,6,FALSE,9})', 'PEARSON({1,3,5}, {2,6,9})'],
    ['RSQ({1,TRUE,3,4}, {2,5,6,9})', 'RSQ({1,3,4}, {2,6,9})'],
    ['SLOPE({1,2,3}, {FALSE,2,4})', 'SLOPE({2,3}, {2,4})'],
    ['INTERCEPT({1,2,3,7}, {1,TRUE,4,5})', 'INTERCEPT({1,3,7}, {1,4,5})'],
    ['STEYX({2,3,9,1,TRUE}, {6,5,11,7,5})', 'STEYX({2,3,9,1}, {6,5,11,7})'],
    ['COVARIANCE.P({1,TRUE,3}, {1,2,4})', 'COVARIANCE.P({1,3}, {1,4})'],
    ['COVARIANCE.S({1,2,3}, {1,2,FALSE})', 'COVARIANCE.S({1,2}, {1,2})'],
    ['FORECAST(2, {1,TRUE,3,5}, {1,2,3,4})', 'FORECAST(2, {1,3,5}, {1,3,4})'],
    ['FORECAST.LINEAR(2, {1,2,3,5}, {1,2,TRUE,4})', 'FORECAST.LINEAR(2, {1,2,5}, {1,2,4})'],
    ['T.TEST({1,2,TRUE,4}, {2,3,5,6}, 2, 1)', 'T.TEST({1,2,4}, {2,3,6}, 2, 1)'],
    ['T.TEST({1,2,TRUE,4}, {2,3,5}, 2, 2)', 'T.TEST({1,2,4}, {2,3,5}, 2, 2)'],
    ['T.TEST({1,2,4}, {2,FALSE,3,5}, 1, 3)', 'T.TEST({1,2,4}, {2,3,5}, 1, 3)'],
    ['F.TEST({1,2,TRUE,4}, {2,3,5})', 'F.TEST({1,2,4}, {2,3,5})'],
    ['CHISQ.TEST({3,5,TRUE,4}, {4,4,4,4})', 'CHISQ.DIST.RT(0.5, 3)'],
  ])('%s is %s, in every domain that has it', (formula, plain) => {
    expect(cell(formula)).toBe(cell(plain));
    expect(decimalCell(formula)).toBe(decimalCell(plain));
    expect(rationalCell(formula)).toBe(rationalCell(plain));
  });

  it('a typed scalar TRUE is still 1', () => {
    expect(cell('LARGE(TRUE, 1)')).toBe(1);
    expect(rationalCell('PERCENTILE.INC({1,2,3}, TRUE)')).toBe('3');
  });

  it('data left with no number is the error the page names', () => {
    for (const name of ['LARGE', 'SMALL', 'PERCENTILE.INC', 'QUARTILE.INC', 'TRIMMEAN']) {
      expect(cell(`${name}({TRUE,FALSE}, 0)`), name).toBe('#NUM!');
      expect(rationalCell(`${name}({TRUE,FALSE}, 0)`), name).toBe('#NUM!');
    }
    expect(cell('PERCENTRANK.INC({TRUE}, 1)')).toBe('#NUM!');
    expect(cell('Z.TEST({TRUE,FALSE}, 1)')).toBe('#N/A');
    for (const name of ['PEARSON', 'RSQ', 'SLOPE', 'INTERCEPT']) {
      expect(cell(`${name}({TRUE,1}, {1,FALSE})`), name).toBe('#N/A');
      expect(decimalCell(`${name}({TRUE,1}, {1,FALSE})`), name).toBe('#N/A');
    }
    expect(cell('FORECAST(1, {TRUE}, {2})')).toBe('#N/A');
    expect(cell('CORREL({TRUE}, {1})')).toBe('#DIV/0!');
    expect(cell('COVARIANCE.P({TRUE}, {1})')).toBe('#DIV/0!');
    expect(cell('STEYX({TRUE,1,2}, {1,2,3})')).toBe('#DIV/0!');
    expect(cell('CHISQ.TEST({TRUE,FALSE}, {1,2})')).toBe('#N/A');
    expect(cell('F.TEST({TRUE,1}, {1,2})')).toBe('#DIV/0!');
  });

  it('the counts are checked before a pair is dropped', () => {
    expect(cell('CORREL({1,2,TRUE}, {1,2})')).toBe('#N/A');
  });
});

describe('the exact domains', () => {
  const exactSet = [
    'LARGE(A, 2)',
    'SMALL(A, 2)',
    'PERCENTILE.INC(A, 0.3)',
    'PERCENTILE.EXC(A, 0.4)',
    'QUARTILE.INC(A, 3)',
    'QUARTILE.EXC(A, 1)',
    'PERCENTRANK.INC(A, 0.5, 4)',
    'PERCENTRANK.EXC(A, 0.5, 4)',
    'TRIMMEAN(A, 0.4)',
    'RSQ(A, B)',
    'SLOPE(A, B)',
    'INTERCEPT(A, B)',
    'COVARIANCE.P(A, B)',
    'COVARIANCE.S(A, B)',
    'FORECAST(1.5, A, B)',
    'FORECAST.LINEAR(1.5, A, B)',
  ];

  it('Decimal equals Rational on every array function both implement, error values included', async () => {
    await fc.assert(
      fc.property(pairs, fc.constantFrom(...exactSet), ([first, second], template) => {
        const formula = template.replace('A', array(first)).replace('B', array(second));
        const exact = evaluateRational(formula, { language: excelRational });
        const rounded = evaluateDecimal(formula, { language: excelDecimal, scale: 12, rounding: 'halfEven' });
        if (isFailure(exact) || isFailure(rounded)) {
          expect(isFailure(exact) && isFailure(rounded) && excelError(exact) === excelError(rounded)).toBe(true);
          return;
        }
        expect(rounded.eq(exact.toDecimal({ scale: 12, rounding: 'halfEven' }))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('float agrees with the exact value to 1e-9', async () => {
    await fc.assert(
      fc.property(pairs, fc.constantFrom(...exactSet), ([first, second], template) => {
        const formula = template.replace('A', array(first)).replace('B', array(second));
        const float = cell(formula);
        const exact = evaluateRational(formula, { language: excelRational });
        if (isFailure(exact)) {
          expect(float).toBe(excelError(exact));
          return;
        }
        expect(float).toBeCloseTo(exact.toNumber(), 9);
      }),
      { numRuns: 300 },
    );
  });

  it('give exact fractions where Excel shows a rounded double', () => {
    expect(rationalCell('SLOPE({2,3,9,1,8,7,5}, {6,5,11,7,5,4,4})')).toBe('11/36');
    expect(rationalCell('COVARIANCE.S({2,4,8}, {5,11,12})')).toBe('29/3');
    expect(decimalCell('INTERCEPT({2,3,9,1,8}, {6,5,11,7,5})', 10)).toBe('0.0483870968');
  });

  it('Decimal rounds a root once, by the context rounding, signed modes included', () => {
    // r = 0.98198050606196…: the sixth decimal is 0, so a root cut there must still round up.
    expect(decimalCell('CORREL({1,2,3}, {1,2,4})', 5, 'up')).toBe('0.98199');
    expect(decimalCell('CORREL({1,2,3}, {1,2,4})', 5, 'down')).toBe('0.98198');
    expect(decimalCell('CORREL({1,2,3}, {1,2,4})', 5, 'halfEven')).toBe('0.98198');
    expect(decimalCell('CORREL({1,2,3}, {-1,-2,-4})', 5, 'floor')).toBe('-0.98199');
    expect(decimalCell('CORREL({1,2,3}, {-1,-2,-4})', 5, 'ceiling')).toBe('-0.98198');
    expect(decimalCell('STEYX({2,3,9,1,8,7,5}, {6,5,11,7,5,4,4})', 6)).toBe('3.305719');
  });

  it('Decimal reports whether the root was exact', () => {
    expect(compiled('CORREL({1,2,3}, {3,2,1})').detailed()).toEqual({ value: expect.anything(), exact: true });
    expect(compiled('CORREL({1,2,3}, {3,2,1})')().toString()).toBe('-1.0000');
    expect(compiled('CORREL({1,2,3}, {1,2,4})').detailed()).toEqual({ value: expect.anything(), exact: false });
  });

  it('Decimal CORREL squared is RSQ, to the rounding of the root', async () => {
    await fc.assert(
      fc.property(pairs, ([first, second]) => {
        const [a, b] = [array(first), array(second)];
        const r = evaluateDecimal(`CORREL(${a}, ${b})`, { language: excelDecimal, scale: 30, rounding: 'halfEven' });
        const square = evaluateRational(`RSQ(${a}, ${b})`, { language: excelRational });
        if (isFailure(r) || isFailure(square)) {
          expect(isFailure(r) && isFailure(square) && excelError(r) === excelError(square)).toBe(true);
          return;
        }
        expect(r.toRational().pow(2).minus(square).abs().lt('1e-28')).toBe(true);
      }),
    );
  });

  it('leave the tests out, and the roots in Rational: not-in-domain at compile, no float fallback', () => {
    const tests = ['T.TEST({1,2},{3,4},2,2)', 'F.TEST({1,2},{3,5})', 'CHISQ.TEST({1,2},{2,1})', 'Z.TEST({1,2},1)'];
    for (const formula of tests) {
      expect(() =>
        compileDecimal(parseText(formula, { language: excelDecimal }), { language: excelDecimal }),
      ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
    }
    for (const formula of [...tests, 'CORREL({1,2},{3,5})', 'PEARSON({1,2},{3,5})', 'STEYX({1,2,3},{3,5,4})']) {
      expect(() =>
        compileRational(parseText(formula, { language: excelRational }), { language: excelRational }),
      ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
    }
    expect(excelDomains('CORREL')).toEqual(['float', 'decimal']);
    expect(excelDomains('RSQ')).toEqual(['float', 'decimal', 'rational']);
    expect(excelDomains('T.TEST')).toEqual(['float']);
  });
});
