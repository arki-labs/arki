/**
 * Excel's rules for the math & trigonometry functions, one test per rule, on
 * the real bound languages. The documented examples are in
 * `math-trig.reference.test.ts`; these pin the rules those examples do not
 * reach: ROUND's 15-digit step, MOD's sign, the significance sign rules,
 * truncated integer arguments, error values, the array functions' shape
 * rules, and exact results in Decimal and Rational.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';
import { isFailure, orThrow } from '@arki/failure';
import * as fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { ExcelFunction } from '../index.js';
import type { MathTrigName } from './names.js';
import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { compile, evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { print } from '../../print.js';
import { compile as compileRational, evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excelError } from '../errors.js';
import { excel as excelFloat } from '../float.js';
import { excel } from '../index.js';
import { excel as excelRational } from '../rational.js';
import { mathTrigDecimal } from './decimal.js';
import { mathTrigNames } from './names.js';
import { mathTrigRational } from './rational.js';

type Problem = Parameters<typeof excelError>[0];

/** What a cell shows: the number, or the Excel error value. */
function cell(formula: string): number | string | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

function shown(result: Decimal | Rational | Problem): string | undefined {
  return isFailure(result) || result instanceof Error ? excelError(result) : result.toString();
}

/** A Decimal result as text, at `scale` with half-even rounding when a step must round. */
function decimalCell(formula: string, scale = 20): string | undefined {
  return shown(evaluateDecimal(formula, { language: excelDecimal, scale, rounding: 'halfEven' }));
}

/** Whether a Decimal result kept its exact value (scale 10, half-even). */
function isExact(formula: string): boolean {
  return compileDecimal(parseText(formula, { language: excelDecimal }), {
    language: excelDecimal,
    scale: 10,
    rounding: 'halfEven',
  }).detailed().exact;
}

function rationalCell(formula: string): string | undefined {
  return shown(evaluateRational(formula, { language: excelRational }));
}

describe('ROUND, ROUNDUP and ROUNDDOWN round the 15-digit value, half away from zero', () => {
  it('reads 0.15*3 (0.44999999999999996 in binary) as 0.45, as Excel does', () => {
    expect(cell('ROUND(0.15*3, 1)')).toBe(0.5);
    expect(cell('ROUND(1.15*7, 1)')).toBe(8.1);
    expect(cell('ROUNDUP(0.1+0.2, 1)')).toBe(0.3);
    expect(cell('ROUNDDOWN(1.15*100, 0)')).toBe(115);
    expect(cell('ROUND(1.005, 2)')).toBe(1.01);
    expect(cell('ROUND(2.675, 2)')).toBe(2.68);
  });

  it('rounds half away from zero, truncates the digits argument, and accepts any digits', () => {
    expect(cell('ROUND(2.5, 0)')).toBe(3);
    expect(cell('ROUND(-2.5, 0)')).toBe(-3);
    expect(cell('ROUND(2.15, 1.9)')).toBe(2.2);
    expect(cell('ROUND(2.15, 5000)')).toBe(2.15);
    expect(cell('ROUND(626.3, -5000)')).toBe(0);
  });

  it('is symmetric: ROUND(-x, d) = -ROUND(x, d)', async () => {
    await fc.assert(
      fc.property(fc.double({ min: -1e9, max: 1e9, noNaN: true }), fc.integer({ min: -6, max: 6 }), (x, digits) => {
        const positive = cell(`ROUND(${x}, ${digits})`);
        const negative = cell(`ROUND(-(${x}), ${digits})`);
        expect(typeof positive === 'number' && typeof negative === 'number' && negative === -positive).toBe(true);
      }),
    );
  });

  it('is exact in Decimal and Rational, with no 15-digit step to need', () => {
    expect(decimalCell('ROUND(2.675, 2)')).toBe('2.68');
    expect(decimalCell('ROUND(2.5, 3)')).toBe('2.5');
    expect(decimalCell('ROUND(-50.55, -2)')).toBe('-100');
    expect(rationalCell('ROUND(1/3, 2)')).toBe('33/100');
    expect(rationalCell('ROUNDUP(-1/3, 0)')).toBe('-1');
  });
});

describe('INT floors, TRUNC goes toward zero', () => {
  it('splits on negative numbers', () => {
    expect([cell('INT(-0.5)'), cell('TRUNC(-0.5)')]).toEqual([-1, 0]);
    expect(cell('TRUNC(-3.14159, 2)')).toBe(-3.14);
    expect(decimalCell('INT(-8.9)')).toBe('-9');
    expect(rationalCell('TRUNC(-17/2)')).toBe('-8');
  });
});

describe('MOD is n - d·INT(n/d)', () => {
  it('takes the sign of the divisor and adds back up to n, in every domain', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -1e6, max: 1e6 }), fc.integer({ min: -1000, max: 1000 }), (n, d) => {
        fc.pre(d !== 0);
        const mod = cell(`MOD(${n}, ${d})`);
        const whole = cell(`INT(${n}/${d})`);
        expect(typeof mod === 'number' && typeof whole === 'number').toBe(true);
        if (typeof mod !== 'number' || typeof whole !== 'number') return;
        expect(mod === 0 || Math.sign(mod) === Math.sign(d)).toBe(true);
        expect(Math.abs(mod)).toBeLessThan(Math.abs(d));
        expect(d * whole + mod).toBe(n);
        expect(decimalCell(`MOD(${n}, ${d})`)).toBe(String(mod));
        expect(rationalCell(`MOD(${n}, ${d})`)).toBe(String(mod));
      }),
    );
  });

  it('keeps fractions exact in Decimal and Rational', () => {
    expect(decimalCell('MOD(-5.5, 2)')).toBe('0.5');
    expect(rationalCell('MOD(7/2, -1/3)')).toBe('-1/6');
  });

  it('dividing by zero is #DIV/0!, for MOD and QUOTIENT', () => {
    expect([cell('MOD(1, 0)'), cell('QUOTIENT(1, 0)')]).toEqual(['#DIV/0!', '#DIV/0!']);
    expect([decimalCell('MOD(1, 0)'), rationalCell('QUOTIENT(1, 0)')]).toEqual(['#DIV/0!', '#DIV/0!']);
  });
});

describe('integer arguments are truncated; negative counts are #NUM!', () => {
  it('reads FACT(5.9) as FACT(5) and COMBIN(8.9, 2.9) as COMBIN(8, 2)', () => {
    expect([cell('FACT(5.9)'), cell('COMBIN(8.9, 2.9)'), cell('FACTDOUBLE(7.5)')]).toEqual([120, 28, 105]);
    expect([cell('GCD(24.9, 36.2)'), cell('LCM(4.5, 6.9)'), cell('MULTINOMIAL(1.5, 2.5)')]).toEqual([12, 12, 3]);
  });

  it('rejects negative counts, more chosen than there are, and GCD or LCM arguments past 2^53', () => {
    for (const formula of [
      'FACT(-1)',
      'FACTDOUBLE(-1)',
      'COMBIN(-1, 0)',
      'COMBIN(2, 3)',
      'COMBINA(2, 3)',
      'MULTINOMIAL(1, -1)',
      'GCD(-1, 2)',
      'LCM(2^53, 2)',
    ]) {
      expect(cell(formula), formula).toBe('#NUM!');
    }
    expect([cell('GCD(0, 0)'), cell('LCM(0, 5)'), cell('COMBINA(0, 0)')]).toEqual([0, 0, 1]);
  });

  it('a result past the largest double is #NUM!, also when only the bigint is large', () => {
    expect(cell('FACT(170)')).toBeCloseTo(7.257415615307994e306, -292);
    for (const formula of ['FACT(171)', 'FACTDOUBLE(400)', 'COMBIN(1030, 515)']) {
      expect(cell(formula), formula).toBe('#NUM!');
    }
    expect(cell('COMBIN(1E300, 1)')).toBe(1e300);
  });

  it('is exact in Decimal and Rational, within the digits budget', () => {
    expect(decimalCell('FACT(25)')).toBe('15511210043330985984000000');
    expect(rationalCell('COMBIN(100, 50)')).toBe('100891344545564193334812497256');
    expect(rationalCell('MULTINOMIAL(2, 3, 4)')).toBe('1260');
    const over = evaluateDecimal('FACT(5000)', { language: excelDecimal });
    expect(over).toMatchObject({ code: 'expr.over_budget' });
  });
});

describe('the significance functions follow Excel’s sign rules', () => {
  it('legacy CEILING and FLOOR: a positive number with a negative significance is #NUM!', () => {
    expect([cell('CEILING(2.5, -1)'), cell('FLOOR(2.5, -1)')]).toEqual(['#NUM!', '#NUM!']);
    expect([cell('CEILING(2.5, 0)'), cell('FLOOR(0, 0)'), cell('FLOOR(2.5, 0)')]).toEqual([0, 0, '#DIV/0!']);
    expect([cell('FLOOR(-2.5, 2)'), cell('CEILING(-2.5, -2)')]).toEqual([-4, -4]);
  });

  it('.MATH takes a mode for negative numbers; TRUE reads as 1', () => {
    expect([cell('CEILING.MATH(-5.5, 2, TRUE)'), cell('FLOOR.MATH(-5.5, 2, TRUE)')]).toEqual([-6, -4]);
    expect([cell('CEILING.MATH(5.5, -2, 1)'), cell('FLOOR.MATH(5.5, -2, 1)')]).toEqual([6, 4]);
    expect(cell('CEILING.MATH(5.5, 0)')).toBe(0);
  });

  it('.PRECISE and ISO.CEILING ignore the significance sign', () => {
    const results = ['CEILING.PRECISE(-4.3, -2)', 'ISO.CEILING(-4.3, -2)', 'FLOOR.PRECISE(-4.3, -2)'].map(f => cell(f));
    expect(results).toEqual([-4, -4, -6]);
  });

  it('MROUND: mismatched signs are #NUM!, a zero multiple is 0, halves go away from zero', () => {
    expect([cell('MROUND(-5, 2)'), cell('MROUND(5, 0)'), cell('MROUND(7.5, 5)'), cell('MROUND(-7.5, -5)')]).toEqual([
      '#NUM!',
      0,
      10,
      -10,
    ]);
  });

  it('rounds the decimal you typed: CEILING(0.3, 0.1) is 0.3, in every domain', () => {
    expect([cell('CEILING(0.3, 0.1)'), decimalCell('CEILING(0.3, 0.1)'), rationalCell('CEILING(0.3, 0.1)')]).toEqual([
      0.3,
      '0.3',
      '3/10',
    ]);
  });

  it('EVEN and ODD round away from zero; ODD(0) is 1', () => {
    expect([cell('EVEN(0)'), cell('ODD(0)'), cell('EVEN(-0.1)'), cell('ODD(-0.1)')]).toEqual([0, 1, -2, -1]);
    expect([decimalCell('EVEN(2.01)'), rationalCell('ODD(-7/2)')]).toEqual(['4', '-5']);
  });
});

describe('logarithms, powers and trigonometry', () => {
  it('LOG defaults to base 10 and is exact at powers; base 1 is #DIV/0!', () => {
    expect([cell('LOG(1000)'), cell('LOG(1024, 2)'), cell('LOG10(0.001)')]).toEqual([3, 10, -3]);
    expect([cell('LOG(10, 1)'), cell('LOG(0)'), cell('LOG(10, -2)'), cell('LN(0)'), cell('LOG10(-1)')]).toEqual([
      '#DIV/0!',
      '#NUM!',
      '#NUM!',
      '#NUM!',
      '#NUM!',
    ]);
  });

  it('ATAN2 takes (x, y), the reverse of Math.atan2; (0, 0) is #DIV/0!', () => {
    expect([cell('ATAN2(1, 0)'), cell('ATAN2(0, 1)'), cell('ATAN2(0, 0)')]).toEqual([0, Math.PI / 2, '#DIV/0!']);
  });

  it('POWER follows Excel’s ^: 0^0 is #NUM!, 0 to a negative power #DIV/0!, no real root #NUM!', () => {
    expect([cell('POWER(0, 0)'), cell('POWER(0, -1)'), cell('POWER(-8, 1/3)'), cell('POWER(-2, 3)')]).toEqual([
      '#NUM!',
      '#DIV/0!',
      '#NUM!',
      -8,
    ]);
    expect([decimalCell('POWER(0, 0)'), decimalCell('POWER(0.5, -2)'), decimalCell('POWER(2, 0.5)', 10)]).toEqual([
      '#NUM!',
      '4',
      '1.4142135624',
    ]);
  });

  it('a function with no value at a point gives Excel’s error value', () => {
    const errors = {
      'ASIN(2)': '#NUM!',
      'ACOS(-1.5)': '#NUM!',
      'ACOSH(0.5)': '#NUM!',
      'ATANH(1)': '#NUM!',
      'ACOTH(1)': '#NUM!',
      'ACOTH(0.5)': '#NUM!',
      'COT(0)': '#DIV/0!',
      'COTH(0)': '#DIV/0!',
      'CSC(0)': '#DIV/0!',
      'CSCH(0)': '#DIV/0!',
      'COT(2^27)': '#NUM!',
      'SEC(-2^27)': '#NUM!',
      'SQRTPI(-1)': '#NUM!',
      'EXP(1000)': '#NUM!',
      'SINH(1000)': '#NUM!',
    };
    expect(Object.fromEntries(Object.keys(errors).map(formula => [formula, cell(formula)]))).toEqual(errors);
    expect([cell('ACOT(0)'), cell('SECH(1000)')]).toEqual([Math.PI / 2, 0]);
  });
});

describe('Decimal rounds the inexact functions to { scale, rounding }', () => {
  it('gives the correctly rounded value at the scale', () => {
    expect(decimalCell('PI()', 10)).toBe('3.1415926536');
    expect(decimalCell('SQRTPI(1)', 6)).toBe('1.772454');
    expect(decimalCell('SQRTPI(1E10)', 4)).toBe('177245.3851');
    expect(decimalCell('DEGREES(1)', 10)).toBe('57.2957795131');
    expect(decimalCell('RADIANS(180)', 10)).toBe('3.1415926536');
    expect(decimalCell('RADIANS(-123456789)', 3)).toBe('-2154727.452');
    expect(decimalCell('LN(10)', 10)).toBe('2.3025850930');
    expect(decimalCell('EXP(1)', 10)).toBe('2.7182818285');
    expect(decimalCell('LOG(10, 1)')).toBe('#DIV/0!');
  });

  it('stays exact where the value is exact, and says so', () => {
    const exact = ['SQRT(2.25)', 'LOG(8, 4)', 'LOG10(1000)', 'EXP(0)', 'LN(1)', 'POWER(4, 0.5)', 'SUM(0.1, 0.2)'];
    for (const formula of exact) {
      expect(isExact(formula), formula).toBe(true);
    }
    for (const formula of ['SQRT(2)', 'PI()', 'DEGREES(1)', 'LN(2)', 'POWER(3, -1)']) {
      expect(isExact(formula), formula).toBe(false);
    }
  });

  it('with the default rounding (unnecessary) an inexact result fails, never rounds silently', () => {
    for (const formula of ['SQRT(2)', 'PI()', 'SQRTPI(1)', 'DEGREES(1)', 'RADIANS(1)', 'EXP(1)', 'LN(2)']) {
      const result = evaluateDecimal(formula, { language: excelDecimal });
      expect(isFailure(result) ? result.cause : result, formula).toMatchObject({ name: 'RoundingNecessaryError' });
    }
    const total = evaluateDecimal('SUM(0.1, 0.2, 0.3) + SUMSQ(0.1) + PRODUCT(0.5, 0.5)', { language: excelDecimal });
    expect(orThrow(total).toString()).toBe('0.86');
  });
});

/** `values` as an array constant of `columns` per row: `[1, 2, 3, 4]` by 2 is `{1,2;3,4}`. */
function arrayText(values: readonly (number | string)[], columns: number): string {
  const rows: string[] = [];
  for (let start = 0; start < values.length; start += columns) rows.push(values.slice(start, start + columns).join(','));
  return `{${rows.join(';')}}`;
}

/** The n×n identity as an array constant. */
function identity(n: number): string {
  return arrayText(
    Array.from({ length: n * n }, (_, index) => (index % (n + 1) === 0 ? 1 : 0)),
    n,
  );
}

describe('the array functions follow Excel’s shape rules', () => {
  it('SUMPRODUCT needs arrays of one shape, else #VALUE!; a scalar is a 1×1 array', () => {
    expect(cell('SUMPRODUCT({1,2;3,4})')).toBe(10);
    expect(cell('SUMPRODUCT(5, 3)')).toBe(15);
    // https://learn.microsoft.com/office/vba/api/excel.worksheetfunction.sumproduct: "must have the same dimensions".
    expect(cell('SUMPRODUCT({1,2}, {1;2})')).toBe('#VALUE!');
    expect(cell('SUMPRODUCT({1,2,3}, {1,2})')).toBe('#VALUE!');
    expect(decimalCell('SUMPRODUCT({1,2}, {1;2})')).toBe('#VALUE!');
    expect(rationalCell('SUMPRODUCT({1,2,3}, {1,2})')).toBe('#VALUE!');
  });

  it('SUMX2MY2, SUMX2PY2 and SUMXMY2 pair the values in reading order; a different count is #N/A', () => {
    // Microsoft: a different number of values returns #N/A. A row and a column of one count still pair.
    expect(cell('SUMXMY2({1,2,3}, {1;2;5})')).toBe(4);
    for (const name of ['SUMX2MY2', 'SUMX2PY2', 'SUMXMY2']) {
      expect(cell(`${name}({1,2}, {1,2,3})`), name).toBe('#N/A');
      expect(decimalCell(`${name}({1,2}, {1,2,3})`), name).toBe('#N/A');
      expect(rationalCell(`${name}({1;2;3}, 4)`), name).toBe('#N/A');
    }
  });

  it('MDETERM needs a square array of at most 73 rows, else #VALUE!; a scalar is its own determinant', () => {
    expect(cell('MDETERM({1,2;3,4;5,6})')).toBe('#VALUE!');
    expect(rationalCell('MDETERM({1,2,3})')).toBe('#VALUE!');
    expect(cell('MDETERM(5)')).toBe(5);
    // 73 × 73 values pass the default parse limits; Excel's documented limit is 73 rows.
    const limits = { length: 100_000, tokens: 100_000, nodes: 100_000 };
    expect(evaluate(`MDETERM(${identity(73)})`, { language: excelFloat, limits })).toBe(1);
    const over = evaluate(`MDETERM(${identity(74)})`, { language: excelFloat, limits });
    expect(isFailure(over) && excelError(over)).toBe('#VALUE!');
    const exactOver = evaluateRational(`MDETERM(${identity(74)})`, { language: excelRational, limits });
    expect(isFailure(exactOver) && excelError(exactOver)).toBe('#VALUE!');
  });

  it('an array where no array is taken is #VALUE!', () => {
    expect(cell('SERIESSUM({1,2}, 1, 1, {1})')).toBe('#VALUE!');
    expect(cell('ROUND({1,2}, 0)')).toBe('#VALUE!');
  });
});

describe('TRUE and FALSE inside an array follow each function’s documented rule', () => {
  it('SUMPRODUCT counts them as 0 ("treats array entries that are not numeric as if they were zeros")', () => {
    // 1·2 + 3·4; TRUE·5 counts 0. A scalar TRUE is not inside an array, so it stays 1.
    expect(cell('SUMPRODUCT({1,TRUE,3}, {2,5,4})')).toBe(14);
    expect(cell('SUMPRODUCT({FALSE,2})')).toBe(2);
    expect(decimalCell('SUMPRODUCT({1,TRUE,3}, {2,5,4})')).toBe('14');
    expect(rationalCell('SUMPRODUCT({1,2,3}, {2,5,TRUE})')).toBe('12');
  });

  it('the SUMX functions ignore a pair with a logical on either side ("those values are ignored")', () => {
    // Only the pair (1, 2) counts: (1 − 2)² = 1, 1² + 2² = 5, 1² − 2² = −3.
    for (const [name, value] of [
      ['SUMXMY2', '1'],
      ['SUMX2PY2', '5'],
      ['SUMX2MY2', '-3'],
    ] as const) {
      const formula = `${name}({1,TRUE,3}, {2,5,FALSE})`;
      expect(cell(formula), formula).toBe(Number(value));
      expect(decimalCell(formula), formula).toBe(value);
      expect(rationalCell(formula), formula).toBe(value);
    }
  });

  it('MDETERM and SERIESSUM take numbers only: a logical is #VALUE!', () => {
    expect(cell('MDETERM({1,TRUE;0,1})')).toBe('#VALUE!');
    expect(decimalCell('MDETERM({1,0;0,FALSE})')).toBe('#VALUE!');
    expect(rationalCell('MDETERM({TRUE})')).toBe('#VALUE!');
    expect(cell('SERIESSUM(2, 1, 1, {1,TRUE})')).toBe('#VALUE!');
  });
});

describe('MDETERM', () => {
  it('is exact in Decimal and Rational; float carries about 16 digits, as Microsoft documents', () => {
    // Microsoft: "the determinant of a singular matrix may differ from zero by 1E-16".
    expect(rationalCell('MDETERM({1,2,3;4,5,6;7,8,9})')).toBe('0');
    expect(decimalCell('MDETERM({1,2,3;4,5,6;7,8,9})')).toBe('0');
    expect(Math.abs(Number(cell('MDETERM({1,2,3;4,5,6;7,8,9})')))).toBeLessThan(1e-14);
    expect(rationalCell('MDETERM({0.1,0.2;0.3,0.4})')).toBe('-1/50');
    expect(decimalCell('MDETERM({0.1,0.2;0.3,0.4})')).toBe('-0.02');
    expect(Number(cell('MDETERM({0.1,0.2;0.3,0.4})'))).toBeCloseTo(-0.02, 15);
  });

  it('swaps rows at a zero pivot, which flips the sign', () => {
    expect(rationalCell('MDETERM({0,1;1,0})')).toBe('-1');
    expect(decimalCell('MDETERM({0,2,0;1,0,0;0,0,3})')).toBe('-6');
    expect(rationalCell('MDETERM({0,1;0,1})')).toBe('0');
    expect(cell('MDETERM({0,1;1,0})')).toBe(-1);
  });

  it('of a product is the product of the determinants, exactly in Rational', async () => {
    const matrix = fc.array(fc.integer({ min: -3, max: 3 }), { minLength: 9, maxLength: 9 });
    await fc.assert(
      fc.property(matrix, matrix, (a, b) => {
        const product = Array.from({ length: 9 }, (_, index) => {
          const row = Math.trunc(index / 3);
          const column = index % 3;
          return [0, 1, 2].reduce((total, k) => total + (a[row * 3 + k] ?? 0) * (b[k * 3 + column] ?? 0), 0);
        });
        const formula = `MDETERM(${arrayText(product, 3)}) - MDETERM(${arrayText(a, 3)})*MDETERM(${arrayText(b, 3)})`;
        expect(rationalCell(formula), formula).toBe('0');
        expect(Math.abs(Number(cell(formula))), formula).toBeLessThan(1e-9);
      }),
    );
  });

  it('counts n³ steps for its elimination', () => {
    const expr = parseText('MDETERM({1,2;3,4})', { language: excelFloat });
    // The call, the array and its 4 values are 6 steps; eliminating a 2×2 array counts 8 more.
    expect(() => compile(expr, { language: excelFloat, limits: { steps: 13 } })).toThrow(/steps/);
    expect(compile(expr, { language: excelFloat, limits: { steps: 14 } })()).toBeCloseTo(-2, 14);
    const exact = parseText('MDETERM({1,2;3,4})', { language: excelRational });
    expect(() => compileRational(exact, { language: excelRational, limits: { steps: 13 } })).toThrow(/steps/);
    expect(compileRational(exact, { language: excelRational, limits: { steps: 14 } })().toString()).toBe('-2');
  });
});

describe('the sums of squares and SUMPRODUCT', () => {
  const values = fc.array(
    fc.integer({ min: -100_000, max: 100_000 }).map(n => n / 1000),
    { minLength: 1, maxLength: 9 },
  );

  it('SUMXMY2 = SUMX2PY2 − 2·SUMPRODUCT and SUMX2MY2 = SUMPRODUCT(x, x) − SUMPRODUCT(y, y), exactly', async () => {
    await fc.assert(
      fc.property(values, values, (x, y) => {
        const n = Math.min(x.length, y.length);
        const a = arrayText(x.slice(0, n), n);
        const b = arrayText(y.slice(0, n), n);
        const formulas = [
          `SUMXMY2(${a}, ${b}) - (SUMX2PY2(${a}, ${b}) - 2*SUMPRODUCT(${a}, ${b}))`,
          `SUMX2MY2(${a}, ${b}) - (SUMPRODUCT(${a}, ${a}) - SUMPRODUCT(${b}, ${b}))`,
        ];
        for (const formula of formulas) {
          expect(rationalCell(formula), formula).toBe('0');
          // Decimal keeps the scale of its terms: 0.000000 is exactly 0.
          expect(Number(decimalCell(formula)), formula).toBe(0);
        }
      }),
    );
  });

  it('Decimal and Rational agree on every array function', async () => {
    const nine = fc.array(
      fc.integer({ min: -100_000, max: 100_000 }).map(n => (n / 1000).toString()),
      { minLength: 9, maxLength: 9 },
    );
    await fc.assert(
      fc.property(nine, nine, (x, y) => {
        const a = arrayText(x, 3);
        const b = arrayText(y, 3);
        const formulas = ['SUMPRODUCT', 'SUMX2MY2', 'SUMX2PY2', 'SUMXMY2'].map(name => `${name}(${a}, ${b})`);
        for (const formula of [...formulas, `MDETERM(${a})`]) {
          const viaDecimal = orThrow(evaluateDecimal(formula, { language: excelDecimal }));
          const viaRational = orThrow(evaluateRational(formula, { language: excelRational }));
          expect(viaDecimal.toRational().eq(viaRational), formula).toBe(true);
        }
      }),
    );
  });
});

describe('SERIESSUM', () => {
  it('sums aᵢ·x^(n + i·m) over the coefficients in reading order', () => {
    // 1·2¹ + 3·2³ + 5·2⁵ = 2 + 24 + 160.
    expect(cell('SERIESSUM(2, 1, 2, {1,3;5,0})')).toBe(186);
    expect(cell('SERIESSUM(2, 1, 2, 4)')).toBe(8);
  });

  it('0^0 is #NUM!, any other power of 0 gives 0, and a power with no real value is #NUM!', () => {
    // LibreOffice: "0^0 is undefined, Excel returns #NUM! error".
    expect(cell('SERIESSUM(0, 0, 1, {1,2})')).toBe('#NUM!');
    expect(cell('SERIESSUM(0, 1, 1, {1,2})')).toBe(0);
    expect(cell('SERIESSUM(-8, 0.5, 1, {1})')).toBe('#NUM!');
  });

  it('is float-only: its powers have any exponent', () => {
    const result = evaluateDecimal('SERIESSUM(2, 1, 2, {1})', { language: excelDecimal });
    expect(isFailure(result) ? result.cause : result).toMatchObject({ code: 'not-in-domain' });
  });
});

describe('domains', () => {
  it('Rational has no roots, logarithms, π or trigonometry: not-in-domain, never a float fallback', () => {
    for (const formula of ['SQRT(4)', 'LN(1)', 'PI()', 'SIN(0)', 'POWER(2, 2)', 'DEGREES(0)']) {
      const result = evaluateRational(formula, { language: excelRational });
      expect(isFailure(result) ? result.cause : result, formula).toMatchObject({ code: 'not-in-domain' });
    }
    expect(Object.keys(mathTrigRational).every(name => name in mathTrigDecimal)).toBe(true);
  });

  it('Decimal has no trigonometry', () => {
    const result = evaluateDecimal('COS(0)', { language: excelDecimal });
    expect(isFailure(result) ? result.cause : result).toMatchObject({ code: 'not-in-domain' });
  });

  it('Decimal and Rational agree on every exact function', async () => {
    const formulas = [
      'ROUND(x, 1)',
      'ROUNDUP(x, -1)',
      'ROUNDDOWN(x, 2)',
      'TRUNC(x, 1)',
      'INT(x)',
      'MROUND(x, 0.25)',
      'CEILING(x, 0.5)',
      'FLOOR(x, 0.5)',
      'CEILING.MATH(x, 3, 1)',
      'FLOOR.MATH(x, 3, 1)',
      'CEILING.PRECISE(x, 0.2)',
      'ISO.CEILING(x, 0.2)',
      'FLOOR.PRECISE(x, 0.2)',
      'EVEN(x)',
      'ODD(x)',
      'MOD(x, 0.7)',
      'QUOTIENT(x, 0.7)',
      'ABS(x) + SIGN(x)',
      'SUM(x, 1.5) + PRODUCT(x, 2) + SUMSQ(x)',
    ];
    const value = fc.integer({ min: -1e6, max: 1e6 }).map(n => (n / 1000).toString());
    await fc.assert(
      fc.property(value, fc.constantFrom(...formulas), (x, formula) => {
        const text = formula.replaceAll('x', `(${x})`);
        const viaDecimal = evaluateDecimal(text, { language: excelDecimal });
        const viaRational = evaluateRational(text, { language: excelRational });
        const sameKind = isFailure(viaDecimal) === isFailure(viaRational);
        expect(sameKind, text).toBe(true);
        if (!isFailure(viaDecimal) && !isFailure(viaRational)) {
          expect(viaDecimal.toRational().eq(viaRational), text).toBe(true);
        }
      }),
    );
  });
});

describe('names', () => {
  it('reads any case and prints Excel’s spelling', () => {
    expect(print(parseText('ceiling.math(-5.5, 2, true) + iso.Ceiling(pi())', { language: excel }))).toBe(
      'CEILING.MATH(-5.5, 2, TRUE) + ISO.CEILING(PI())',
    );
  });

  it('checks arity: PI() takes none, SUM up to 255', () => {
    expect(cell('PI(1)')).toBeUndefined();
    expect(cell(`SUM(${Array.from({ length: 255 }, () => '1').join(', ')})`)).toBe(255);
    const over = evaluate(`SUM(${Array.from({ length: 256 }, () => '1').join(', ')})`, { language: excelFloat });
    expect(over).toMatchObject({ cause: { code: 'arity' } });
  });

  it('types: the names come from the table, written once', () => {
    expectTypeOf<MathTrigName>().toEqualTypeOf<Extract<keyof typeof mathTrigNames, string>>();
    expectTypeOf<MathTrigName>().toExtend<ExcelFunction>();
    expectTypeOf<'CEILING.MATH'>().toExtend<MathTrigName>();
    expectTypeOf(mathTrigNames.SUM.arity).toEqualTypeOf<readonly [1, 255]>();
  });
});
