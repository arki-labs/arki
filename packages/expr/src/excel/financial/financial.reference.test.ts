/**
 * The financial functions against every worked example on Microsoft's
 * support pages, in each domain that implements them, plus the Excel rules
 * the pages state (errors, truncation, sign convention, timing).
 *
 * A result is compared at the digits the page shows: `($59,777.15)` is
 * `'-59777.15'`, so the float and the Decimal value must round to it.
 */
import type { Decimal } from '@arki/math/decimal';
import { isFailure, orThrow } from '@arki/failure';
import { RoundingNecessaryError } from '@arki/math/errors';
import * as fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { ExcelErrorValue, ExcelFunction } from '../index.js';
import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { ExprLimitError } from '../../errors.js';
import { compile, evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import { excelError } from '../index.js';
import { excel as excelRational } from '../rational.js';

type Example = readonly [formula: string, shown: string];

/** Each page's examples, with cell values written into the formula. */
const EXAMPLES: Readonly<Record<string, readonly Example[]>> = {
  // https://support.microsoft.com/en-us/office/pv-function-23879d31-0e02-4321-be01-da16e8168cbd
  PV: [['PV(0.08/12, 12*20, 500, 0, 0)', '-59777.15']],
  // https://support.microsoft.com/en-us/office/fv-function-2eef9f44-a084-4c61-bdd8-4fe4bb1b71b3
  FV: [
    ['FV(0.06/12, 10, -200, -500, 1)', '2581.40'],
    ['FV(0.12/12, 12, -1000)', '12682.50'],
    ['FV(0.11/12, 35, -2000, 0, 1)', '82846.25'],
    ['FV(0.06/12, 12, -100, -1000, 1)', '2301.40'],
  ],
  // https://support.microsoft.com/en-us/office/pmt-function-0214da64-9a63-4996-bc20-214433fa6441
  PMT: [
    ['PMT(0.08/12, 10, 10000)', '-1037.03'],
    ['PMT(0.08/12, 10, 10000, 0, 1)', '-1030.16'],
    ['PMT(0.06/12, 18*12, 0, 50000)', '-129.08'],
  ],
  // https://support.microsoft.com/en-us/office/nper-function-240535b5-6653-4d2d-bfcf-b6a38151d815
  NPER: [
    ['NPER(0.12/12, -100, -1000, 10000, 1)', '59.6738657'],
    ['NPER(0.12/12, -100, -1000, 10000)', '60.0821229'],
    ['NPER(0.12/12, -100, -1000)', '-9.57859404'],
  ],
  // https://support.microsoft.com/en-us/office/ipmt-function-5cce0ad6-8402-4a41-8d29-61a0b054cb6f
  IPMT: [
    ['IPMT(0.1/12, 1, 3*12, 8000)', '-66.67'],
    ['IPMT(0.1, 3, 3, 8000)', '-292.45'],
  ],
  // https://support.microsoft.com/en-us/office/ppmt-function-c370d9e3-7749-4ca4-beea-b06c6ac95e1b
  PPMT: [
    ['PPMT(0.1/12, 1, 2*12, 2000)', '-75.62'],
    ['PPMT(0.08, 10, 10, 200000)', '-27598.05'],
  ],
  // https://support.microsoft.com/en-us/office/cumipmt-function-61067bb0-9016-427d-b95b-1a752af0e606
  CUMIPMT: [
    ['CUMIPMT(0.09/12, 30*12, 125000, 13, 24, 0)', '-11135.23213'],
    ['CUMIPMT(0.09/12, 30*12, 125000, 1, 1, 0)', '-937.5'],
  ],
  // https://support.microsoft.com/en-us/office/cumprinc-function-94a4516d-bd65-41a1-bc16-053a6af4c04d
  CUMPRINC: [
    ['CUMPRINC(0.09/12, 30*12, 125000, 13, 24, 0)', '-934.1071234'],
    ['CUMPRINC(0.09/12, 30*12, 125000, 1, 1, 0)', '-68.27827118'],
  ],
  // https://support.microsoft.com/en-us/office/rate-function-9f665657-4a7e-4bb7-a030-83fc59e748ce
  // The page shows the monthly rate as "1%" (0.77 % at two decimals) and the annual one as 9.24%.
  RATE: [
    ['RATE(4*12, -200, 8000)', '0.0077'],
    ['RATE(4*12, -200, 8000)*12', '0.0924'],
  ],
  // https://support.microsoft.com/en-us/office/ispmt-function-fa58adb6-9d39-4ce0-8f43-75399cea56cc
  // The page's only example is an image with no values in its text. These rows follow the page's
  // stated rule instead (periods count from 0; the principal falls evenly): a 4 000 loan over 4
  // periods at 10 % owes 4 000, 3 000, 2 000, 1 000 at the start of each, so 400, 300, 200, 100 interest.
  ISPMT: [
    ['ISPMT(0.1, 0, 4, 4000)', '-400'],
    ['ISPMT(0.1, 1, 4, 4000)', '-300'],
    ['ISPMT(0.1, 2, 4, 4000)', '-200'],
    ['ISPMT(0.1, 3, 4, 4000)', '-100'],
  ],
  // https://support.microsoft.com/en-us/office/npv-function-8672cb67-2576-4d07-b67b-ac28acf2a568
  NPV: [
    ['NPV(0.1, -10000, 3000, 4200, 6800)', '1188.44'],
    ['NPV(0.08, 8000, 9200, 10000, 12000, 14500) + -40000', '1922.06'],
    ['NPV(0.08, 8000, 9200, 10000, 12000, 14500, -9000) + -40000', '-3749.47'],
  ],
  // https://support.microsoft.com/en-us/office/effect-function-910d4e4c-79e2-4009-95e6-507e04f11bc4
  EFFECT: [['EFFECT(0.0525, 4)', '0.0535427']],
  // https://support.microsoft.com/en-us/office/nominal-function-7f1ae29b-6b92-435e-b950-ad8b190ddd2b
  NOMINAL: [['NOMINAL(0.053543, 4)', '0.05250032']],
  // https://support.microsoft.com/en-us/office/pduration-function-44f33460-5be5-4c90-b857-22308892adaf
  PDURATION: [
    ['PDURATION(0.025, 2000, 2200)', '3.86'],
    ['PDURATION(0.025/12, 1000, 1200)', '87.6'],
  ],
  // https://support.microsoft.com/en-us/office/rri-function-6f5822d8-7ef1-4233-944c-79e8172930f4
  RRI: [['RRI(96, 10000, 11000)', '0.0009933']],
  // https://support.microsoft.com/en-us/office/sln-function-cdb666e5-c1c6-40a7-806a-e695edc2f1c8
  SLN: [['SLN(30000, 7500, 10)', '2250']],
  // https://support.microsoft.com/en-us/office/syd-function-069f8106-b60b-4ca2-98e0-2a0f206bdb27
  SYD: [
    ['SYD(30000, 7500, 10, 1)', '4090.91'],
    ['SYD(30000, 7500, 10, 10)', '409.09'],
  ],
  // https://support.microsoft.com/en-us/office/db-function-354e7d28-5f93-4ff1-8a52-eb4ee549d9d7
  DB: [
    ['DB(1000000, 100000, 6, 1, 7)', '186083.33'],
    ['DB(1000000, 100000, 6, 2, 7)', '259639.42'],
    ['DB(1000000, 100000, 6, 3, 7)', '176814.44'],
    ['DB(1000000, 100000, 6, 4, 7)', '120410.64'],
    ['DB(1000000, 100000, 6, 5, 7)', '81999.64'],
    ['DB(1000000, 100000, 6, 6, 7)', '55841.76'],
    ['DB(1000000, 100000, 6, 7, 7)', '15845.10'],
  ],
  // https://support.microsoft.com/en-us/office/ddb-function-519a7a37-8772-4c96-85c0-ed2c209717a5
  DDB: [
    ['DDB(2400, 300, 10*365, 1)', '1.32'],
    ['DDB(2400, 300, 10*12, 1, 2)', '40.00'],
    ['DDB(2400, 300, 10, 1, 2)', '480.00'],
    ['DDB(2400, 300, 10, 2, 1.5)', '306.00'],
    ['DDB(2400, 300, 10, 10)', '22.12'],
  ],
  // https://support.microsoft.com/en-us/office/vdb-function-dde4e207-f3fa-488d-91d2-66d55e861d73
  VDB: [
    ['VDB(2400, 300, 10*365, 0, 1)', '1.32'],
    ['VDB(2400, 300, 10*12, 0, 1)', '40.00'],
    ['VDB(2400, 300, 10, 0, 1)', '480.00'],
    ['VDB(2400, 300, 10*12, 6, 18)', '396.31'],
    ['VDB(2400, 300, 10*12, 6, 18, 1.5)', '311.81'],
    ['VDB(2400, 300, 10, 0, 0.875, 1.5)', '315.00'],
  ],
  // https://support.microsoft.com/en-us/office/dollarde-function-db85aab0-1677-428a-9dfd-a38476693427
  DOLLARDE: [
    ['DOLLARDE(1.02, 16)', '1.125'],
    ['DOLLARDE(1.1, 32)', '1.3125'],
  ],
  // https://support.microsoft.com/en-us/office/dollarfr-function-0835d163-3023-4a33-9824-3042c5d4f495
  DOLLARFR: [
    ['DOLLARFR(1.125, 16)', '1.02'],
    ['DOLLARFR(1.125, 32)', '1.04'],
  ],
  // The array functions: the page's cell ranges are written as array constants.
  // https://support.microsoft.com/en-us/office/irr-function-64925eaa-9988-495b-b290-3ad0c163c1bc
  IRR: [
    ['IRR({-70000, 12000, 15000, 18000, 21000})', '-0.021'],
    ['IRR({-70000, 12000, 15000, 18000, 21000, 26000})', '0.087'],
    ['IRR({-70000, 12000, 15000}, -0.1)', '-0.444'],
  ],
  // https://support.microsoft.com/en-us/office/mirr-function-b020f038-7492-4fb4-93c1-35c345b53524
  MIRR: [
    ['MIRR({-120000, 39000, 30000, 21000, 37000, 46000}, 0.1, 0.12)', '0.13'],
    ['MIRR({-120000, 39000, 30000, 21000}, 0.1, 0.12)', '-0.05'],
    ['MIRR({-120000, 39000, 30000, 21000, 37000, 46000}, 0.1, 0.14)', '0.13'],
  ],
  // https://support.microsoft.com/en-us/office/fvschedule-function-bec29522-bd87-4082-bab9-a241f3fb251d
  FVSCHEDULE: [['FVSCHEDULE(1, {0.09, 0.11, 0.1})', '1.33089']],
};

/** Roots found by iteration: float-only, `not-in-domain` in Decimal and Rational. */
const FLOAT_ONLY = new Set(['RATE', 'IRR']);

/** The functions Rational implements (exact for every input); the rest are `not-in-domain` there. */
const RATIONAL = new Set(['ISPMT', 'SLN', 'SYD', 'DOLLARDE', 'DOLLARFR', 'FVSCHEDULE']);

function decimalsOf(shown: string): number {
  return shown.split('.')[1]?.length ?? 0;
}

const examples = Object.entries(EXAMPLES).flatMap(([name, rows]) => rows.map(([formula, shown]) => ({ name, formula, shown })));

/** The number, or the Excel error value a failed evaluation shows. */
function floatCell(formula: string): number | ExcelErrorValue | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

function decimalCell(formula: string): Decimal | ExcelErrorValue | undefined {
  const result = evaluateDecimal(formula, { language: excelDecimal, scale: 20, rounding: 'halfEven' });
  return isFailure(result) ? excelError(result) : result;
}

function rationalCell(formula: string): string | undefined {
  const result = evaluateRational(formula, { language: excelRational });
  return isFailure(result) ? excelError(result) : result.toString();
}

describe('the financial names', () => {
  it('are Excel function names of the language', () => {
    expectTypeOf<'PMT' | 'NPV' | 'VDB' | 'DOLLARFR'>().toExtend<ExcelFunction>();
    expect(Object.keys(EXAMPLES)).toHaveLength(25);
  });
});

describe('Microsoft’s worked examples', () => {
  it.each(examples)('$formula shows $shown in float', ({ formula, shown }) => {
    const value = floatCell(formula);
    expect(typeof value === 'number' ? value.toFixed(decimalsOf(shown)) : value).toBe(shown);
  });

  it.each(examples.filter(({ name }) => !FLOAT_ONLY.has(name)))('$formula shows $shown in Decimal', ({ formula, shown }) => {
    const value = decimalCell(formula);
    expect(typeof value === 'object' ? value.toFixed(decimalsOf(shown), 'halfUp') : value).toBe(shown);
  });

  it.each(examples.filter(({ name }) => RATIONAL.has(name)))(
    '$formula is exact in Rational',
    ({ formula, shown }) => {
      const result = orThrow(evaluateRational(formula, { language: excelRational }));
      expect(result.toDecimal({ scale: decimalsOf(shown), rounding: 'halfUp' }).toFixed(decimalsOf(shown))).toBe(shown);
    },
  );

  it('the exact ones are exact in Rational: SYD is 45000/11, not a rounded 4090.91', () => {
    expect(rationalCell('SYD(30000, 7500, 10, 1)')).toBe('45000/11');
    expect(rationalCell('DOLLARDE(1.02, 16) + DOLLARFR(1.125, 32)')).toBe('433/200');
  });

  it('every other financial function is not-in-domain in Rational: no silent float', () => {
    const others = Object.keys(EXAMPLES).filter(name => !RATIONAL.has(name));
    for (const name of others) {
      const formula = EXAMPLES[name]?.[0]?.[0] ?? '';
      expect(evaluateRational(formula, { language: excelRational })).toMatchObject({
        code: 'expr.invalid_text',
        cause: { code: 'not-in-domain' },
      });
    }
  });
});

describe('Excel’s rules for money', () => {
  it('money paid out is negative: a loan received gives a negative payment, deposits a positive balance', () => {
    expect(floatCell('PMT(0.01, 12, 1000)')).toBeLessThan(0);
    expect(floatCell('FV(0.01, 12, -100)')).toBeGreaterThan(0);
    expect(floatCell('PV(0.01, 12, -100)')).toBeGreaterThan(0);
  });

  it('type other than 0 is the start of the period, whatever its value', () => {
    const atStart = floatCell('PMT(0.01, 12, 1000, 0, 1)');
    expect(floatCell('PMT(0.01, 12, 1000, 0, 2)')).toBe(atStart);
    expect(floatCell('PMT(0.01, 12, 1000, 0, -1)')).toBe(atStart);
    expect(atStart).not.toBe(floatCell('PMT(0.01, 12, 1000, 0, 0)'));
    // A payment at the start of period 1 carries no interest.
    expect(floatCell('IPMT(0.01, 1, 12, 1000, 0, 1)')).toBe(0);
  });

  it('NPV discounts the first value one full period, so NPV(10 %, 110) is 100', () => {
    expect(floatCell('NPV(0.1, 110)')).toBeCloseTo(100, 12);
    expect(String(decimalCell('NPV(0.1, 110)'))).toBe('100');
  });

  it('DB rounds its rate to 3 places: 1 - 0.1^(1/6) = 0.31871… is used as 0.319', () => {
    expect(floatCell('DB(1000000, 100000, 6, 1)')).toBe(319_000);
    expect(String(decimalCell('DB(1000000, 100000, 6, 1)'))).toBe('319000');
  });

  it('with no rate, the payment equation is linear', () => {
    expect(floatCell('PMT(0, 10, 1000)')).toBe(-100);
    expect(floatCell('FV(0, 10, -100, -1000)')).toBe(2000);
    expect(floatCell('PV(0, 10, -100)')).toBe(1000);
    expect(floatCell('NPER(0, -100, 1000)')).toBe(10);
    expect(floatCell('IPMT(0, 3, 10, 1000)')).toBe(0);
  });

  it('VDB without the switch is the declining balance alone; with it the asset ends at its salvage value', () => {
    // Over the whole life the switch to straight line depreciates exactly cost − salvage.
    expect(floatCell('VDB(2400, 300, 10, 0, 10)')).toBeCloseTo(2100, 9);
    const declining = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(period => `DDB(2400, 300, 10, ${period})`).join(' + ');
    expect(floatCell('VDB(2400, 300, 10, 0, 10, 2, 1)')).toBeCloseTo(Number(floatCell(declining)), 9);
  });
});

describe('Excel’s argument rules', () => {
  it.each([
    // CUMIPMT, CUMPRINC: rate, nper, pv ≤ 0; start < 1, end < 1, start > end; type not 0 or 1.
    ['CUMIPMT(0, 360, 125000, 1, 1, 0)', '#NUM!'],
    ['CUMIPMT(0.0075, 0, 125000, 1, 1, 0)', '#NUM!'],
    ['CUMIPMT(0.0075, 360, 0, 1, 1, 0)', '#NUM!'],
    ['CUMIPMT(0.0075, 360, 125000, 0, 1, 0)', '#NUM!'],
    ['CUMPRINC(0.0075, 360, 125000, 1, 0, 0)', '#NUM!'],
    ['CUMPRINC(0.0075, 360, 125000, 3, 2, 0)', '#NUM!'],
    ['CUMPRINC(0.0075, 360, 125000, 1, 1, 2)', '#NUM!'],
    // EFFECT, NOMINAL: rate ≤ 0 or npery < 1.
    ['EFFECT(0, 4)', '#NUM!'],
    ['EFFECT(0.05, 0.9)', '#NUM!'],
    ['NOMINAL(-0.01, 4)', '#NUM!'],
    ['NOMINAL(0.05, 0)', '#NUM!'],
    // PDURATION: every argument positive. RRI: invalid values.
    ['PDURATION(0, 1000, 1200)', '#NUM!'],
    ['PDURATION(0.025, -1000, 1200)', '#NUM!'],
    ['RRI(0, 10000, 11000)', '#NUM!'],
    ['RRI(5, 0, 11000)', '#NUM!'],
    // DOLLARDE, DOLLARFR: fraction < 0 is #NUM!, 0 <= fraction < 1 is #DIV/0!.
    ['DOLLARDE(1.02, -1)', '#NUM!'],
    ['DOLLARDE(1.02, 0.5)', '#DIV/0!'],
    ['DOLLARFR(1.125, -16)', '#NUM!'],
    ['DOLLARFR(1.125, 0)', '#DIV/0!'],
    // per outside 1..nper, no periods, a division by zero.
    ['IPMT(0.01, 0, 12, 1000)', '#NUM!'],
    ['PPMT(0.01, 13, 12, 1000)', '#NUM!'],
    ['PMT(0.01, 0, 1000)', '#NUM!'],
    ['NPER(0, 0, 1000)', '#NUM!'],
    ['NPV(-1, 100, 200)', '#DIV/0!'],
    ['SLN(1000, 100, 0)', '#DIV/0!'],
    ['ISPMT(0.1, 1, 0, 1000)', '#DIV/0!'],
    ['SYD(1000, 100, 10, 11)', '#NUM!'],
    // Depreciation: a period outside the life, a month outside 1..12, salvage above cost.
    ['DB(1000, 100, 6, 7)', '#NUM!'],
    ['DB(1000, 100, 6, 8, 7)', '#NUM!'],
    ['DB(1000, 100, 6, 1, 13)', '#NUM!'],
    ['DDB(2400, 300, 10, 11)', '#NUM!'],
    ['DDB(2400, 3000, 10, 1)', '#NUM!'],
    ['VDB(2400, 300, 10, 0, 11)', '#NUM!'],
    ['VDB(2400, 300, 10, 5, 4)', '#NUM!'],
  ] as const)('%s is %s in float and in Decimal', (formula, value) => {
    expect(floatCell(formula)).toBe(value);
    expect(decimalCell(formula)).toBe(value);
  });

  it('npery, fractions and cumulative periods are truncated to whole numbers', () => {
    expect(floatCell('EFFECT(0.0525, 4.9)')).toBe(floatCell('EFFECT(0.0525, 4)'));
    expect(floatCell('NOMINAL(0.053543, 4.9)')).toBe(floatCell('NOMINAL(0.053543, 4)'));
    expect(floatCell('DOLLARDE(1.02, 16.9)')).toBe(floatCell('DOLLARDE(1.02, 16)'));
    expect(floatCell('CUMIPMT(0.0075, 360, 125000, 13.7, 24.2, 0)')).toBe(
      floatCell('CUMIPMT(0.0075, 360, 125000, 13, 24, 0)'),
    );
    expect(rationalCell('DOLLARFR(1.125, 16.9)')).toBe('51/50');
  });

  it('reads optional arguments as Excel’s defaults: fv 0, type 0, factor 2, month 12', () => {
    expect(floatCell('PV(0.01, 12, -100)')).toBe(floatCell('PV(0.01, 12, -100, 0, 0)'));
    expect(floatCell('DDB(2400, 300, 10, 2)')).toBe(floatCell('DDB(2400, 300, 10, 2, 2)'));
    expect(floatCell('DB(1000, 100, 5, 2)')).toBe(floatCell('DB(1000, 100, 5, 2, 12)'));
  });
});

/**
 * Excel's documented solver: Newton from the guess, 20 steps, stop when
 * successive results agree to 1e-7; else #NUM!. A replica, to show where
 * this package returns a rate Excel does not.
 */
function excelNewton(nper: number, pmt: number, pv: number, guess = 0.1): number | undefined {
  const f = (r: number): number => pv * (1 + r) ** nper + (pmt * ((1 + r) ** nper - 1)) / r;
  let rate = guess;
  for (let step = 0; step < 20; step++) {
    const slope = (f(rate + 1e-6) - f(rate - 1e-6)) / 2e-6;
    const next = rate - f(rate) / slope;
    if (!Number.isFinite(next)) return undefined;
    if (Math.abs(next - rate) < 1e-7) return next;
    rate = next;
  }
  return undefined;
}

describe('RATE', () => {
  it('returns a rate where Excel’s 20 Newton steps from 10 % give #NUM! (a documented difference)', () => {
    // Borrow 100, repay 1000 a period for 5 periods: about 1000 % a period.
    expect(excelNewton(5, -1000, 100)).toBeUndefined();
    const rate = floatCell('RATE(5, -1000, 100)');
    expect(Number(rate)).toBeCloseTo(9.99994, 5);
    expect(floatCell(`PV(${String(rate)}, 5, -1000)`)).toBeCloseTo(100, 6);
  });

  it('is #NUM! when no rate solves the equation, and takes a guess to pick a root', () => {
    expect(floatCell('RATE(48, 200, 8000)')).toBe('#NUM!');
    expect(floatCell('RATE(0, -200, 8000)')).toBe('#NUM!');
    expect(Number(floatCell('RATE(48, -200, 8000, 0, 0, 0.5)'))).toBeCloseTo(0.0077014725, 9);
  });

  it('is float-only: an iterated root has no exact value, so it is not-in-domain in Decimal', () => {
    expect(evaluateDecimal('RATE(48, -200, 8000)', { language: excelDecimal, rounding: 'halfEven' })).toMatchObject({
      cause: { code: 'not-in-domain' },
    });
  });
});

/**
 * Excel's IRR search as Microsoft describes it: from `guess`, at most 20
 * Newton steps, done when a step moves the rate by under 0.00001 percent.
 * `undefined` where Excel shows #NUM!.
 */
function excelIrrSearch(values: readonly number[], guess = 0.1): number | undefined {
  let rate = guess;
  for (let step = 0; step < 20; step++) {
    let npv = 0;
    let slope = 0;
    for (const [period, value] of values.entries()) {
      npv += value / (1 + rate) ** period;
      slope -= (period * value) / (1 + rate) ** (period + 1);
    }
    const next = rate - npv / slope;
    if (!Number.isFinite(next)) return undefined;
    if (Math.abs(next - rate) < 1e-7) return next;
    rate = next;
  }
  return undefined;
}

describe('IRR', () => {
  it('returns the rate where Excel’s 20 steps from 10 % give #NUM! (a documented difference, as for RATE)', () => {
    // Pay 1, receive 1 000 000 a period later: the rate is 999 999, about 20 doublings away from 10 %.
    expect(excelIrrSearch([-1, 1_000_000])).toBeUndefined();
    expect(floatCell('IRR({-1, 1000000})')).toBeCloseTo(999_999, 3);
  });

  it('finds the root the guess points away from: Microsoft’s two-year example needs a guess in Excel', () => {
    // From 10 % Excel's steps leave the valid range (rate > -100 %); a guess of -10 % finds -44.4 %.
    expect(excelIrrSearch([-70_000, 12_000, 15_000])).toBeLessThan(-1);
    expect(floatCell('IRR({-70000, 12000, 15000})')).toBeCloseTo(-0.44350694133474, 12);
  });

  it('makes the net present value 0: NPV(IRR(v), v₁…) + v₀ = 0', () => {
    const rate = floatCell('IRR({-70000, 12000, 15000, 18000, 21000, 26000})');
    expect(Number(floatCell(`NPV(${String(rate)}, 12000, 15000, 18000, 21000, 26000) - 70000`))).toBeCloseTo(0, 6);
  });

  it('is #NUM! without a payment and an income, and for one value', () => {
    expect(floatCell('IRR({100, 200})')).toBe('#NUM!');
    expect(floatCell('IRR({-100, -200}, 0.2)')).toBe('#NUM!');
    expect(floatCell('IRR(-100)')).toBe('#NUM!');
  });

  it('counts 20 steps per cash flow for its search', () => {
    const expr = parseText('IRR({-10, 11})', { language: excelFloat });
    // The call, the array and its values (the -10 is a sign and a number) are 5 steps; the search counts 40.
    expect(() => compile(expr, { language: excelFloat, limits: { steps: 44 } })).toThrow(/steps/);
    expect(compile(expr, { language: excelFloat, limits: { steps: 45 } })()).toBeCloseTo(0.1, 12);
  });
});

describe('TRUE and FALSE inside an array follow each function’s documented rule', () => {
  it('IRR and MIRR ignore them: the cash flows close up around them', () => {
    // {-100, TRUE, 110} is the two flows -100 and 110 a period apart: 10 %.
    expect(floatCell('IRR({-100, TRUE, 110})')).toBeCloseTo(0.1, 12);
    expect(floatCell('MIRR({-100, FALSE, 121}, 0.1, 0.1)')).toBeCloseTo(0.21, 12);
    expect(exact('MIRR({-100, FALSE, 121}, 0.1, 0.1)')).toBe('0.21');
    expect(floatCell('IRR({TRUE, 100})')).toBe('#NUM!');
  });

  it('FVSCHEDULE takes numbers or blanks only: a logical rate is #VALUE!', () => {
    expect(floatCell('FVSCHEDULE(1, {0.1, TRUE})')).toBe('#VALUE!');
    expect(decimalCell('FVSCHEDULE(1, {FALSE})')).toBe('#VALUE!');
    expect(rationalCell('FVSCHEDULE(1, {0.1; TRUE})')).toBe('#VALUE!');
  });
});

describe('MIRR and FVSCHEDULE', () => {
  it('MIRR without both a payment and an income is #DIV/0!, as Microsoft documents', () => {
    expect(floatCell('MIRR({100, 200}, 0.1, 0.1)')).toBe('#DIV/0!');
    expect(floatCell('MIRR({-100, 0}, 0.1, 0.1)')).toBe('#DIV/0!');
  });

  it('MIRR is the rate that grows the financed payments into the reinvested income', () => {
    // Pay 100 now, receive 121 in two periods: 10 % a period, whatever the rates.
    expect(floatCell('MIRR({-100, 0, 121}, 0.05, 0.3)')).toBeCloseTo(0.1, 14);
  });

  it('IRR is float-only: an iterated root has no exact value', () => {
    expect(evaluateDecimal('IRR({-100, 110})', { language: excelDecimal, rounding: 'halfEven' })).toMatchObject({
      cause: { code: 'not-in-domain' },
    });
  });

  it('MIRR in Decimal is exact when its root terminates, else rounded to the scale like RRI', () => {
    expect(exact('MIRR({-100, 0, 121}, 0.05, 0.3)')).toBe('0.1');
    const unrounded = evaluateDecimal('MIRR({-120000, 39000, 30000, 21000, 37000, 46000}, 0.1, 0.12)', {
      language: excelDecimal,
    });
    expect(isFailure(unrounded) && unrounded.cause).toBeInstanceOf(RoundingNecessaryError);
    expect(String(decimalCell('MIRR({-120000, 39000, 30000, 21000, 37000, 46000}, 0.1, 0.12)'))).toBe(
      '0.12609413036590514583',
    );
    expect(decimalCell('MIRR({-100, 110}, -1, 0.1)')).toBe('#DIV/0!');
    expect(decimalCell('MIRR({100, 200}, 0.1, 0.1)')).toBe('#DIV/0!');
    // Rational has no roots: not-in-domain, even where this one terminates.
    expect(evaluateRational('MIRR({-100, 0, 121}, 0.05, 0.3)', { language: excelRational })).toMatchObject({
      cause: { code: 'not-in-domain' },
    });
  });

  it('FVSCHEDULE is exact in Decimal and Rational, and a scalar schedule is one rate', () => {
    expect(rationalCell('FVSCHEDULE(1, {0.09, 0.11, 0.1})')).toBe('133089/100000');
    expect(exact('FVSCHEDULE(1000, {0.1; 0.2})')).toBe('1320');
    expect(floatCell('FVSCHEDULE(100, 0.05)')).toBeCloseTo(105, 12);
  });

  it('FVSCHEDULE with one rate n times is FV with that rate over n periods, exactly in Decimal', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -500, max: 500 }), fc.integer({ min: 1, max: 1_000_000 }), (basis, cents) => {
        const rate = (basis / 10_000).toString();
        const principal = (cents / 100).toString();
        expect(exact(`FVSCHEDULE(${principal}, {${rate}, ${rate}, ${rate}})`)).toBe(
          exact(`FV(${rate}, 3, 0, -${principal})`),
        );
      }),
    );
  });
});

/** A Decimal result under the default rounding `'unnecessary'`, which throws unless it is exact. */
function exact(formula: string): string {
  return String(orThrow(evaluateDecimal(formula, { language: excelDecimal })));
}

describe('Decimal results', () => {
  it('stay exact where the answer terminates, with the default rounding "unnecessary"', () => {
    expect(exact('FV(0.05, 2, 0, -100)')).toBe('110.25');
    expect(exact('EFFECT(0.05, 2)')).toBe('0.050625');
    // An exact root and an exact logarithm are found, not rounded.
    expect(exact('RRI(2, 100, 121)')).toBe('0.1');
    expect(exact('NOMINAL(0.21, 2)')).toBe('0.2');
    expect(exact('PDURATION(1, 1, 8)')).toBe('3');
    expect(exact('NPER(1, 0, -1, 8)')).toBe('3');
  });

  it('a result with no finite decimal needs a rounding mode, and then reports exact: false', () => {
    const payment = evaluateDecimal('PMT(0.01, 12, 1000)', { language: excelDecimal });
    expect(isFailure(payment) && payment.cause).toBeInstanceOf(RoundingNecessaryError);
    const f = compileDecimal(parseText('PMT(rate, 10, 1000)', { language: excelDecimal }), {
      language: excelDecimal,
      variables: ['rate'],
      scale: 10,
      rounding: 'halfEven',
    });
    expect(f.detailed({ rate: '0.01' })).toMatchObject({ exact: false });
    expect(f({ rate: '0.01' }).toString()).toBe('-105.5820765512');
    expect(f.detailed({ rate: '0' })).toMatchObject({ exact: true });
  });

  it('a power past the digits budget rounds from guard digits instead of failing', () => {
    // (1 + 0.0525/12)^360 has over 1 000 exact digits.
    const value = decimalCell('PMT(0.004375, 360, 200000)');
    expect(typeof value === 'object' ? value.toFixed(2) : value).toBe(Number(floatCell('PMT(0.004375, 360, 200000)')).toFixed(2));
  });
});

describe('budgets', () => {
  it('Decimal rounds a long walk to guard digits instead of carrying thousands of exact digits', () => {
    // Daily depreciation over ten years: the exact value after period i has about 3.3·i digits.
    const total = decimalCell('VDB(2400, 300, 3650, 0, 3650)');
    expect(typeof total === 'object' ? total.toFixed(9) : total).toBe('2100.000000000');
  });


  it('VDB counts one step per period against the steps budget, so a long walk is refused by a small budget', () => {
    const limits = { steps: 1000 };
    // A short walk fits: 20 steps for the call, 10 for its periods.
    expect(evaluate('VDB(2400, 300, 10, 0, 10)', { language: excelFloat, limits })).toBeCloseTo(2100, 9);
    expect(evaluate('VDB(2400, 300, 3650, 0, 3650)', { language: excelFloat, limits })).toMatchObject({
      code: 'expr.over_budget',
    });
    expect(
      evaluateDecimal('VDB(2400, 300, 3650, 0, 3650)', { language: excelDecimal, rounding: 'halfEven', limits }),
    ).toMatchObject({ code: 'expr.over_budget' });
    // No fixed period cap: a walk the default budget holds runs to the end.
    expect(evaluate('VDB(1000, 0, 200000, 0, 200000)', { language: excelFloat })).toBeCloseTo(1000, 6);
  });

  it('a VDB whose periods are not literals counts its worst case: life when literal, else no budget holds it', () => {
    const limits = { steps: 1000 };
    const boundedByLife = parseText('VDB(2400, 300, 10, a, b)', { language: excelFloat });
    expect(compile(boundedByLife, { language: excelFloat, variables: ['a', 'b'], limits })({ a: 0, b: 10 })).toBeCloseTo(
      2100,
      9,
    );
    const longLife = parseText('VDB(2400, 300, 3650, a, b)', { language: excelFloat });
    expect(() => compile(longLife, { language: excelFloat, variables: ['a', 'b'], limits })).toThrow(ExprLimitError);
    const unbounded = parseText('VDB(2400, 300, n, 0, n)', { language: excelFloat });
    expect(() => compile(unbounded, { language: excelFloat, variables: ['n'] })).toThrow(ExprLimitError);
  });

  it('RATE and VDB cost 20 steps each against the steps budget', () => {
    expect(evaluate('RATE(48, -200, 8000)', { language: excelFloat, limits: { steps: 20 } })).toMatchObject({
      code: 'expr.over_budget',
    });
    expect(typeof evaluate('RATE(48, -200, 8000)', { language: excelFloat, limits: { steps: 25 } })).toBe('number');
  });
});
