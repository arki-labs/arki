/**
 * The engineering functions of the Excel language against Microsoft's worked
 * examples (URL above each), Excel's documented error rules, and true values.
 *
 * Excel's BESSEL* results are accurate to about 1e-7 only (its BESSELJ page
 * shows 0.329925829; the true J_2(1.9) is 0.3299257277), so Microsoft's
 * digits are checked at the 1e-7 scale (within 2e-7) and the true values,
 * from `@arki/math/special`, to 5e-15 relative.
 */
import { orThrow } from '@arki/failure';
import { isDecimal } from '@arki/math/decimal';
import { isRational } from '@arki/math/rational';
import { besselI, besselJ, besselK, besselY, MAX_BESSEL_ORDER } from '@arki/math/special';
import fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { ExcelFunction } from '../index.js';
import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { ExprLimitError } from '../../errors.js';
import { compile, evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { compile as compileRational, evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import { excelError } from '../index.js';
import { excel as excelRational } from '../rational.js';

/** The float value of a formula, or the Excel error value it shows. */
function cell(formula: string): number | string | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

/** The Decimal value of a formula as text, or the Excel error value it shows. */
function decimalCell(formula: string): string | undefined {
  const result = evaluateDecimal(formula, { language: excelDecimal });
  return isDecimal(result) ? result.toString() : excelError(result);
}

/** The Rational value of a formula as text, or the Excel error value it shows. */
function rationalCell(formula: string): string | undefined {
  const result = evaluateRational(formula, { language: excelRational });
  return isRational(result) ? result.toString() : excelError(result);
}

/** One formula in every domain: the same answer, as text. */
function everyDomain(formula: string): readonly (string | undefined)[] {
  const float = cell(formula);
  return [typeof float === 'number' ? String(float) : float, decimalCell(formula), rationalCell(formula)];
}

describe('BESSELI, BESSELJ, BESSELK, BESSELY', () => {
  const cases = [
    // https://support.microsoft.com/en-us/office/besseli-function-8d33855c-9a8d-444b-98e0-852267b1c0df
    ['BESSELI(1.5, 1)', besselI(1, 1.5), 0.981_666_428_577_907_6, 0.981_666_428],
    // https://support.microsoft.com/en-us/office/besselj-function-839cb181-48de-408b-9d80-bd02982d94f7
    ['BESSELJ(1.9, 2)', besselJ(2, 1.9), 0.329_925_727_692_387_2, 0.329_925_829],
    // https://support.microsoft.com/en-us/office/besselk-function-606d11bc-06d3-4d53-9ecb-2803e2b90b70
    ['BESSELK(1.5, 1)', besselK(1, 1.5), 0.277_387_800_456_843_8, 0.277_387_804],
    // https://support.microsoft.com/en-us/office/bessely-function-f3a356b3-da89-42c3-8974-2da54d6353a2
    ['BESSELY(2.5, 1)', besselY(1, 2.5), 0.145_918_137_966_785_8, 0.145_918_138],
  ] as const;

  it.each(cases)('%s: the point comes first, the order second', (formula, library, exact, documented) => {
    const value = cell(formula);
    // The same call as the library with the arguments swapped, so the order mix-up cannot pass.
    expect(value).toBe(library);
    expect(Math.abs(Number(value) / exact - 1)).toBeLessThan(5e-15);
    // Excel's own digits sit up to ~1.01e-7 off (BESSELJ), so they hold at the 1e-7 scale, not below it.
    expect(Math.abs(Number(value) - documented)).toBeLessThan(2e-7);
  });

  it('reads the name in any case', () => {
    expect(cell('besselj(1.9, 2)')).toBe(besselJ(2, 1.9));
  });

  it('truncates the order, as Excel does', () => {
    expect(cell('BESSELJ(1.9, 2.9)')).toBe(besselJ(2, 1.9));
    expect(cell('BESSELI(1.5, 1.99)')).toBe(besselI(1, 1.5));
  });

  it('has no value for a negative order (#NUM!)', () => {
    for (const name of ['BESSELI', 'BESSELJ', 'BESSELK', 'BESSELY']) {
      expect(cell(`${name}(1.5, -1)`)).toBe('#NUM!');
    }
  });

  it('J and I take a negative point; K and Y have no value at x ≤ 0 (#NUM!)', () => {
    expect(cell('BESSELJ(-1.9, 1)')).toBe(besselJ(1, -1.9));
    expect(cell('BESSELI(-1.5, 1)')).toBe(besselI(1, -1.5));
    for (const formula of ['BESSELK(0, 1)', 'BESSELK(-1, 1)', 'BESSELY(0, 1)', 'BESSELY(-1, 1)']) {
      expect(cell(formula)).toBe('#NUM!');
    }
  });

  it('a result past the double range is #NUM!, not Infinity', () => {
    expect(cell('BESSELI(800, 0)')).toBe('#NUM!');
  });

  it('takes orders up to MAX_BESSEL_ORDER; above it there is no value (#NUM!)', () => {
    expect(MAX_BESSEL_ORDER).toBe(100_000);
    expect(cell('BESSELJ(1, 100000)')).toBe(besselJ(100_000, 1));
    for (const name of ['BESSELI', 'BESSELJ', 'BESSELK', 'BESSELY']) {
      expect(cell(`${name}(1, 100001)`)).toBe('#NUM!');
    }
  });

  it('counts the order against the steps budget, so a huge order cannot pass as one cheap call', () => {
    const limits = { steps: 50_000 };
    expect(cell('BESSELJ(1.9, 2)')).toBe(besselJ(2, 1.9));
    expect(evaluate('BESSELJ(1.9, 2)', { language: excelFloat, limits })).toBe(besselJ(2, 1.9));
    expect(evaluate('BESSELJ(1.9, 100000)', { language: excelFloat, limits })).toMatchObject({
      code: 'expr.over_budget',
    });
    // An order that is not a literal counts at its worst case, MAX_BESSEL_ORDER.
    const variable = parseText('BESSELJ(x, n)', { language: excelFloat });
    expect(() => compile(variable, { language: excelFloat, variables: ['x', 'n'], limits })).toThrow(ExprLimitError);
    expect(compile(variable, { language: excelFloat, variables: ['x', 'n'] })({ x: 1.9, n: 2 })).toBe(besselJ(2, 1.9));
  });
});

describe('ERF, ERF.PRECISE, ERFC, ERFC.PRECISE', () => {
  it('matches Microsoft’s examples at the digits shown', () => {
    // https://support.microsoft.com/en-us/excel/functions/erf-function
    expect(cell('ERF(0.745)')).toBeCloseTo(0.707_928_92, 8);
    expect(cell('ERF(1)')).toBeCloseTo(0.842_700_79, 8);
    // https://support.microsoft.com/en-us/excel/functions/erf-precise-function
    expect(cell('ERF.PRECISE(0.745)')).toBeCloseTo(0.707_928_92, 8);
    expect(cell('ERF.PRECISE(1)')).toBeCloseTo(0.842_700_79, 8);
    // https://support.microsoft.com/en-us/excel/functions/erfc-function
    expect(cell('ERFC(1)')).toBeCloseTo(0.157_299_21, 8);
    // https://support.microsoft.com/en-us/excel/functions/erfc-precise-function
    expect(cell('ERFC.PRECISE(1)')).toBeCloseTo(0.157_299_21, 8);
  });

  it('matches the true values to 1e-15 relative', () => {
    // The doubles nearest erf(1) = 0.842700792949714869… and erfc(2) = 0.004677734981047265837….
    expect(Math.abs(Number(cell('ERF(1)')) / 0.842_700_792_949_714_9 - 1)).toBeLessThan(1e-15);
    expect(Math.abs(Number(cell('erfc.precise(2)')) / 0.004_677_734_981_047_266 - 1)).toBeLessThan(1e-15);
  });

  it('ERF with an upper limit integrates from lower to upper: erf(upper) − erf(lower)', () => {
    expect(cell('ERF(0.5, 1)')).toBe(Number(cell('ERF(1)')) - Number(cell('ERF(0.5)')));
    // Swapping the limits flips the sign, so the subtraction order is pinned.
    expect(cell('ERF(1, 0.5)')).toBe(-Number(cell('ERF(0.5, 1)')));
    expect(cell('ERF(0, 1)')).toBe(cell('ERF(1)'));
  });

  it('takes negative values (Excel 2010 and later)', () => {
    expect(cell('ERF(-1)')).toBe(-Number(cell('ERF(1)')));
    expect(cell('ERFC(-1)')).toBeCloseTo(1.842_700_79, 8);
  });
});

describe('DELTA and GESTEP', () => {
  it('DELTA matches Microsoft’s examples in every domain; number2 defaults to 0', () => {
    // https://support.microsoft.com/en-us/excel/functions/delta-function
    expect(everyDomain('DELTA(5, 4)')).toEqual(['0', '0', '0']);
    expect(everyDomain('DELTA(5, 5)')).toEqual(['1', '1', '1']);
    expect(everyDomain('DELTA(0.5, 0)')).toEqual(['0', '0', '0']);
    expect(everyDomain('DELTA(0)')).toEqual(['1', '1', '1']);
    expect(everyDomain('DELTA(0.5)')).toEqual(['0', '0', '0']);
  });

  it('DELTA compares exact values in Decimal and Rational, and doubles in float', () => {
    expect(everyDomain('DELTA(0.1 + 0.2, 0.3)')).toEqual(['0', '1', '1']);
  });

  it('GESTEP matches Microsoft’s examples in every domain; step defaults to 0', () => {
    // https://support.microsoft.com/en-us/excel/functions/gestep-function
    expect(everyDomain('GESTEP(5, 4)')).toEqual(['1', '1', '1']);
    expect(everyDomain('GESTEP(5, 5)')).toEqual(['1', '1', '1']);
    expect(everyDomain('GESTEP(-4, -5)')).toEqual(['1', '1', '1']);
    expect(everyDomain('GESTEP(-1)')).toEqual(['0', '0', '0']);
    expect(everyDomain('GESTEP(0)')).toEqual(['1', '1', '1']);
    expect(everyDomain('GESTEP(4, 5)')).toEqual(['0', '0', '0']);
  });
});

describe('BITAND, BITOR, BITXOR, BITLSHIFT, BITRSHIFT', () => {
  it('match Microsoft’s examples in every domain', () => {
    // https://support.microsoft.com/en-us/excel/functions/bitand-function
    expect(everyDomain('BITAND(1, 5)')).toEqual(['1', '1', '1']);
    expect(everyDomain('BITAND(13, 25)')).toEqual(['9', '9', '9']);
    // https://support.microsoft.com/en-us/excel/functions/bitor-function
    expect(everyDomain('BITOR(23, 10)')).toEqual(['31', '31', '31']);
    // https://support.microsoft.com/en-us/excel/functions/bitxor-function
    expect(everyDomain('BITXOR(5, 3)')).toEqual(['6', '6', '6']);
    // https://support.microsoft.com/en-us/excel/functions/bitlshift-function
    expect(everyDomain('BITLSHIFT(4, 2)')).toEqual(['16', '16', '16']);
    // https://support.microsoft.com/en-us/excel/functions/bitrshift-function
    expect(everyDomain('BITRSHIFT(13, 2)')).toEqual(['3', '3', '3']);
  });

  it('a negative shift goes the other way', () => {
    expect(everyDomain('BITLSHIFT(13, -2)')).toEqual(['3', '3', '3']);
    expect(everyDomain('BITRSHIFT(4, -2)')).toEqual(['16', '16', '16']);
  });

  it('work on all 48 bits, past the 32 bits of JavaScript’s bit operators', () => {
    expect(everyDomain('BITAND(2^47 + 1, 2^47 + 3)')).toEqual(['140737488355329', '140737488355329', '140737488355329']);
    expect(everyDomain('BITLSHIFT(1, 47)')).toEqual(['140737488355328', '140737488355328', '140737488355328']);
    expect(everyDomain('BITRSHIFT(2^47, 47)')).toEqual(['1', '1', '1']);
    expect(everyDomain('BITOR(2^48 - 1, 0)')).toEqual(['281474976710655', '281474976710655', '281474976710655']);
  });

  it('have no value outside 0 ≤ n < 2^48, for a fraction, or for a shift past 53 (#NUM!)', () => {
    const outside = [
      'BITAND(-1, 5)',
      'BITOR(2^48, 0)',
      'BITXOR(1.5, 1)',
      'BITAND(1, 0.5)',
      'BITLSHIFT(-4, 2)',
      'BITLSHIFT(4, 1.5)',
      'BITLSHIFT(1, 54)',
      'BITRSHIFT(1, -54)',
      // A right shift past 53 would be 0, so only the shift rule can make these #NUM!.
      'BITRSHIFT(1, 54)',
      'BITLSHIFT(1, -54)',
      'BITLSHIFT(0, 54)',
      'BITRSHIFT(2^48, 1)',
    ];
    for (const formula of outside) {
      expect(everyDomain(formula), formula).toEqual(['#NUM!', '#NUM!', '#NUM!']);
    }
    // 53 is still a legal shift: right by 53 clears every bit.
    expect(everyDomain('BITRSHIFT(2^48 - 1, 53)')).toEqual(['0', '0', '0']);
  });

  it('a shifted result of 2^48 or more is #NUM!', () => {
    expect(everyDomain('BITLSHIFT(1, 48)')).toEqual(['#NUM!', '#NUM!', '#NUM!']);
    expect(everyDomain('BITRSHIFT(1, -48)')).toEqual(['#NUM!', '#NUM!', '#NUM!']);
  });

  it('BITOR + BITAND = a + b and BITXOR = BITOR − BITAND, for any 48-bit pair', () => {
    const bits = fc.integer({ min: 0, max: 2 ** 48 - 1 });
    fc.assert(
      fc.property(bits, bits, (a, b) => {
        const and = Number(cell(`BITAND(${a}, ${b})`));
        const or = Number(cell(`BITOR(${a}, ${b})`));
        expect(or + and).toBe(a + b);
        expect(cell(`BITXOR(${a}, ${b})`)).toBe(or - and);
      }),
    );
  });

  it('shifting left then right gives the number back while it stays below 2^48', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 20 - 1 }), fc.integer({ min: 0, max: 28 }), (value, places) => {
        const left = cell(`BITLSHIFT(${value}, ${places})`);
        expect(left).toBe(value * 2 ** places);
        expect(cell(`BITRSHIFT(${left}, ${places})`)).toBe(value);
      }),
    );
  });
});

describe('domains', () => {
  it('ERF* and BESSEL* have no exact value: not-in-domain in Decimal and Rational, never a float fallback', () => {
    for (const formula of ['ERF(1)', 'ERFC.PRECISE(1)', 'BESSELJ(1.9, 2)', 'BESSELK(1.5, 1)']) {
      expect(() => compileDecimal(parseText(formula, { language: excelDecimal }), { language: excelDecimal })).toThrow(
        expect.objectContaining({ code: 'not-in-domain' }),
      );
      expect(() =>
        compileRational(parseText(formula, { language: excelRational }), { language: excelRational }),
      ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
    }
  });

  it('Decimal bit functions keep working past 2^53, where a float loses digits', () => {
    expect(orThrow(evaluateDecimal('BITAND(2^48 - 1, 2^48 - 2)', { language: excelDecimal })).toString()).toBe(
      '281474976710654',
    );
  });
});

describe('types', () => {
  it('every engineering name is an Excel function name, dotted ones included', () => {
    expectTypeOf<'BESSELJ' | 'ERF.PRECISE' | 'ERFC.PRECISE' | 'BITLSHIFT' | 'GESTEP'>().toExtend<ExcelFunction>();
  });
});
