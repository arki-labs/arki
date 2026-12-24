/**
 * Excel's statistical rules, one test each, on the bound languages: sample
 * against population spread, MODE.SNGL's first-occurring mode, the A variants,
 * truncated integer arguments and each documented error value. Then the exact
 * domains and the round trips of every inverse.
 */
import { isFailure, orThrow } from '@arki/failure';
import { RoundingNecessaryError } from '@arki/math/errors';
import * as fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import type { ExcelErrorValue, ExcelFunction } from '../index.js';
import { excelError } from '../index.js';
import { excel as excelRational } from '../rational.js';
import { statisticalDecimal } from './decimal.js';
import { statisticalFloat } from './float.js';
import { statisticalNames } from './names.js';
import { statisticalRational } from './rational.js';

/** The number, or the Excel error value a failed float evaluation shows. */
function cell(formula: string): number | ExcelErrorValue | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

/** The Decimal value as text, or the Excel error value. */
function decimalCell(formula: string): string | undefined {
  const result = evaluateDecimal(formula, { language: excelDecimal, scale: 20, rounding: 'halfEven' });
  return isFailure(result) ? excelError(result) : result.toString();
}

function rationalCell(formula: string): string | undefined {
  const result = evaluateRational(formula, { language: excelRational });
  return isFailure(result) ? excelError(result) : result.toString();
}

describe('the statistical names', () => {
  it('lists the 68 phase-1 functions and the 24 array functions, each with a float implementation', () => {
    expect(Object.keys(statisticalNames)).toHaveLength(92);
    expect(Object.keys(statisticalFloat).toSorted()).toEqual(Object.keys(statisticalNames).toSorted());
  });

  it('are Excel function names of the language', () => {
    expectTypeOf<'NORM.S.DIST'>().toExtend<ExcelFunction>();
    expectTypeOf<Extract<keyof typeof statisticalNames, string>>().toExtend<ExcelFunction>();
    expectTypeOf<keyof typeof statisticalRational>().toEqualTypeOf<keyof typeof statisticalNames>();
  });

  it('reads any case and dotted names', () => {
    expect(cell('norm.s.dist(0, true)')).toBe(0.5);
    expect(cell('Stdev.P(2, 4, 4, 4, 5, 5, 7, 9)')).toBe(2);
  });
});

describe('sample against population spread', () => {
  it('VAR.S and STDEV.S divide by n - 1; VAR.P and STDEV.P by n', () => {
    expect(cell('VAR.S(2, 4, 4, 4, 5, 5, 7, 9)')).toBeCloseTo(32 / 7, 14);
    expect(cell('VAR.P(2, 4, 4, 4, 5, 5, 7, 9)')).toBe(4);
    expect(cell('STDEV.S(2, 4, 4, 4, 5, 5, 7, 9)')).toBeCloseTo(Math.sqrt(32 / 7), 14);
  });

  it('a sample of one value has no spread: #DIV/0!, in every domain; the population spread is 0', () => {
    for (const name of ['VAR.S', 'STDEV.S', 'VARA', 'STDEVA']) expect(cell(`${name}(5)`)).toBe('#DIV/0!');
    expect(decimalCell('VAR.S(5)')).toBe('#DIV/0!');
    expect(decimalCell('STDEV.S(5)')).toBe('#DIV/0!');
    expect(rationalCell('VAR.S(5)')).toBe('#DIV/0!');
    expect(cell('VAR.P(5)')).toBe(0);
    expect(cell('STDEV.P(5)')).toBe(0);
  });

  it('the A variants equal the plain ones for typed numbers', () => {
    const data = '1.5, -2, 8, 0, 3.25';
    for (const [plain, a] of [
      ['AVERAGE', 'AVERAGEA'],
      ['MAX', 'MAXA'],
      ['MIN', 'MINA'],
      ['VAR.S', 'VARA'],
      ['VAR.P', 'VARPA'],
      ['STDEV.S', 'STDEVA'],
      ['STDEV.P', 'STDEVPA'],
      ['COUNT', 'COUNTA'],
    ]) {
      expect(cell(`${a}(${data})`)).toBe(cell(`${plain}(${data})`));
    }
    expect(cell(`COUNT(${data})`)).toBe(5);
  });

  it('SKEW and KURT need enough values that are not all the same: #DIV/0!', () => {
    expect(cell('SKEW(1, 2)')).toBe('#DIV/0!');
    expect(cell('SKEW(3, 3, 3)')).toBe('#DIV/0!');
    expect(cell('SKEW.P(4)')).toBe('#DIV/0!');
    expect(cell('KURT(1, 2, 3)')).toBe('#DIV/0!');
    expect(cell('KURT(2, 2, 2, 2)')).toBe('#DIV/0!');
  });

  it('GEOMEAN and HARMEAN need positive values: #NUM!', () => {
    expect(cell('GEOMEAN(4, 0)')).toBe('#NUM!');
    expect(cell('HARMEAN(4, -1)')).toBe('#NUM!');
    expect(decimalCell('GEOMEAN(4, 0)')).toBe('#NUM!');
    expect(rationalCell('HARMEAN(4, 0)')).toBe('#NUM!');
  });
});

describe('MODE.SNGL', () => {
  it('returns the tied mode that occurs first, not the smallest', () => {
    // 3 and 2 each occur twice; 3 comes first. A sorted mode would give 2.
    expect(cell('MODE.SNGL(3, 2, 2, 3, 1)')).toBe(3);
    expect(decimalCell('MODE.SNGL(3, 2, 2, 3.0, 1)')).toBe('3');
    expect(rationalCell('MODE.SNGL(3, 2, 2, 3, 1)')).toBe('3');
  });

  it('prefers the more frequent value over an earlier one', () => {
    expect(cell('MODE.SNGL(1, 2, 2, 1, 2)')).toBe(2);
  });

  it('is #N/A when no value repeats', () => {
    expect(cell('MODE.SNGL(1, 2, 3)')).toBe('#N/A');
    expect(decimalCell('MODE.SNGL(1, 2, 3)')).toBe('#N/A');
    expect(rationalCell('MODE.SNGL(7)')).toBe('#N/A');
  });

  it('counts 1.0 and 1 as one value in Decimal', () => {
    expect(decimalCell('MODE.SNGL(1.0, 2, 1)')).toBe('1.0');
  });
});

describe('integer arguments are truncated', () => {
  it('in the discrete distributions and the degrees of freedom', () => {
    expect(cell('BINOM.DIST(6.9, 10.7, 0.5, FALSE)')).toBe(cell('BINOM.DIST(6, 10, 0.5, FALSE)'));
    expect(cell('POISSON.DIST(2.99, 5, TRUE)')).toBe(cell('POISSON.DIST(2, 5, TRUE)'));
    expect(cell('HYPGEOM.DIST(1.5, 4.5, 8.5, 20.5, TRUE)')).toBe(cell('HYPGEOM.DIST(1, 4, 8, 20, TRUE)'));
    expect(cell('NEGBINOM.DIST(10.2, 5.8, 0.25, FALSE)')).toBe(cell('NEGBINOM.DIST(10, 5, 0.25, FALSE)'));
    expect(cell('T.DIST(1, 2.9, TRUE)')).toBe(cell('T.DIST(1, 2, TRUE)'));
    expect(cell('CHISQ.DIST(1, 3.5, TRUE)')).toBe(cell('CHISQ.DIST(1, 3, TRUE)'));
    expect(cell('F.INV(0.5, 6.9, 4.1)')).toBe(cell('F.INV(0.5, 6, 4)'));
    expect(cell('CONFIDENCE.NORM(0.05, 2.5, 50.9)')).toBe(cell('CONFIDENCE.NORM(0.05, 2.5, 50)'));
  });

  it('in PERMUT and PERMUTATIONA, in every domain', () => {
    expect(cell('PERMUT(3.9, 2.1)')).toBe(6);
    expect(decimalCell('PERMUT(3.9, 2.1)')).toBe('6');
    expect(rationalCell('PERMUT(7/2, 2)')).toBe('6');
    expect(cell('PERMUTATIONA(3.5, 2.5)')).toBe(9);
    expect(decimalCell('PERMUTATIONA(3.5, 2.5)')).toBe('9');
  });
});

describe('documented error values', () => {
  it.each([
    ['NORM.DIST(1, 0, 0, TRUE)', '#NUM!'],
    ['NORM.INV(0, 0, 1)', '#NUM!'],
    ['NORM.INV(1, 0, 1)', '#NUM!'],
    ['NORM.S.INV(1)', '#NUM!'],
    ['STANDARDIZE(1, 0, -1)', '#NUM!'],
    ['CONFIDENCE.NORM(1, 1, 10)', '#NUM!'],
    ['CONFIDENCE.NORM(0.05, 1, 0.5)', '#NUM!'],
    ['CONFIDENCE.T(0.05, 1, 1)', '#DIV/0!'],
    ['T.DIST(1, 0.5, TRUE)', '#NUM!'],
    ['T.DIST.2T(-1, 5)', '#NUM!'],
    ['T.INV(0, 5)', '#NUM!'],
    ['T.INV(1, 5)', '#NUM!'],
    ['T.INV.2T(1.5, 5)', '#NUM!'],
    ['CHISQ.DIST(-1, 2, TRUE)', '#NUM!'],
    ['CHISQ.DIST(1, 2e10, TRUE)', '#NUM!'],
    ['CHISQ.INV(1.1, 2)', '#NUM!'],
    ['CHISQ.INV.RT(0, 2)', '#NUM!'],
    ['F.DIST(-1, 2, 3, TRUE)', '#NUM!'],
    ['F.DIST.RT(1, 0, 3)', '#NUM!'],
    ['F.INV.RT(0, 2, 3)', '#NUM!'],
    ['EXPON.DIST(-0.1, 1, TRUE)', '#NUM!'],
    ['EXPON.DIST(1, 0, TRUE)', '#NUM!'],
    ['BINOM.DIST(11, 10, 0.5, TRUE)', '#NUM!'],
    ['BINOM.DIST(1, 10, 1.5, TRUE)', '#NUM!'],
    ['BINOM.DIST.RANGE(10, 0.5, 6, 5)', '#NUM!'],
    ['BINOM.INV(10, 0.5, 1.5)', '#NUM!'],
    ['POISSON.DIST(-1, 5, TRUE)', '#NUM!'],
    ['POISSON.DIST(1, -5, TRUE)', '#NUM!'],
    ['GAMMA.DIST(-1, 9, 2, TRUE)', '#NUM!'],
    ['GAMMA.INV(0.5, 0, 2)', '#NUM!'],
    ['BETA.DIST(0.5, 8, 10, TRUE, 1, 3)', '#NUM!'],
    ['BETA.DIST(2, 8, 10, TRUE, 3, 3)', '#NUM!'],
    ['BETA.INV(0, 8, 10)', '#NUM!'],
    ['LOGNORM.DIST(0, 3.5, 1.2, TRUE)', '#NUM!'],
    ['LOGNORM.INV(1, 3.5, 1.2)', '#NUM!'],
    ['WEIBULL.DIST(1, 0, 100, TRUE)', '#NUM!'],
    ['HYPGEOM.DIST(5, 4, 8, 20, TRUE)', '#NUM!'],
    ['HYPGEOM.DIST(0, 15, 8, 20, TRUE)', '#NUM!'],
    ['HYPGEOM.DIST(1, 21, 8, 20, TRUE)', '#NUM!'],
    ['NEGBINOM.DIST(-1, 5, 0.25, TRUE)', '#NUM!'],
    ['NEGBINOM.DIST(1, 0.5, 0.25, TRUE)', '#NUM!'],
    ['GAMMALN(0)', '#NUM!'],
    ['GAMMA(172)', '#NUM!'],
    ['FISHER(1)', '#NUM!'],
    ['FISHER(-1)', '#NUM!'],
    ['PERMUT(0, 0)', '#NUM!'],
    ['PERMUT(2, 3)', '#NUM!'],
    ['PERMUT(5, -1)', '#NUM!'],
    ['PERMUTATIONA(-1, 2)', '#NUM!'],
  ] as const)('%s is %s', (formula, value) => {
    expect(cell(formula)).toBe(value);
  });

  it('a result too large for a double is #NUM!, never Infinity', () => {
    expect(cell('PERMUT(1000, 200)')).toBe('#NUM!');
    expect(cell('PERMUTATIONA(10, 400)')).toBe('#NUM!');
  });
});

describe('the edges Excel allows', () => {
  it('a POISSON.DIST mean of 0 puts every count at 0', () => {
    expect(cell('POISSON.DIST(0, 0, FALSE)')).toBe(1);
    expect(cell('POISSON.DIST(3, 0, FALSE)')).toBe(0);
    expect(cell('POISSON.DIST(3, 0, TRUE)')).toBe(1);
  });

  it('T.INV.2T(1) is 0 and BINOM.DIST.RANGE over every count is 1', () => {
    expect(cell('T.INV.2T(1, 5)')).toBe(0);
    expect(cell('BINOM.DIST.RANGE(10, 0.3, 0, 10)')).toBeCloseTo(1, 15);
  });

  it('BINOM.DIST.RANGE of one count is the probability of that count', () => {
    expect(cell('BINOM.DIST.RANGE(10, 0.5, 6)')).toBe(cell('BINOM.DIST(6, 10, 0.5, FALSE)'));
  });

  it('BINOM.DIST.RANGE keeps its digits far in the upper tail', () => {
    // P(98 <= X <= 99) for X ~ B(100, 0.5) is (C(100,98) + C(100,99)) / 2^100.
    const exact = (4950 + 100) / 2 ** 100;
    // A difference of two cumulative probabilities near 1 would give 0 here.
    expect(Math.abs(Number(cell('BINOM.DIST.RANGE(100, 0.5, 98, 99)')) / exact - 1)).toBeLessThan(1e-12);
  });

  it('BETA.DIST and BETA.INV default to the interval [0, 1]', () => {
    expect(cell('BETA.DIST(0.4, 2, 3, TRUE)')).toBe(cell('BETA.DIST(0.4, 2, 3, TRUE, 0, 1)'));
    expect(cell('BETA.INV(0.3, 2, 3)')).toBe(cell('BETA.INV(0.3, 2, 3, 0, 1)'));
  });

  it('GAUSS keeps its digits near 0, where NORM.S.DIST(z) - 0.5 cancels', () => {
    expect(Number(cell('GAUSS(1e-10)')) / (1e-10 / Math.sqrt(2 * Math.PI))).toBeCloseTo(1, 12);
  });
});

describe('the exact domains', () => {
  it('compute a mean and a variance exactly when they terminate', () => {
    expect(decimalCell('AVERAGE(0.1, 0.2, 0.3, 0.4)')).toBe('0.25');
    expect(decimalCell('VAR.P(1, 2, 3, 4)')).toBe('1.25');
    expect(rationalCell('VAR.S(1, 2, 4)')).toBe('7/3');
    expect(rationalCell('AVEDEV(1, 2, 4)')).toBe('10/9');
    expect(rationalCell('STANDARDIZE(1, 0, 3)')).toBe('1/3');
    expect(rationalCell('HARMEAN(1, 2, 4)')).toBe('12/7');
  });

  it('rounds once, at the context scale, and reports the rounding', () => {
    const f = compileDecimal(parseText('AVERAGE(1, 1, 2)', { language: excelDecimal }), {
      language: excelDecimal,
      scale: 5,
      rounding: 'halfEven',
    });
    expect(f.detailed()).toMatchObject({ exact: false });
    expect(f().toString()).toBe('1.33333');
    const exact = compileDecimal(parseText('STDEV.P(2, 4, 4, 4, 5, 5, 7, 9)', { language: excelDecimal }), {
      language: excelDecimal,
      scale: 3,
      rounding: 'halfEven',
    });
    expect(exact.detailed()).toMatchObject({ exact: true });
    expect(exact().toString()).toBe('2.000');
    const root = compileDecimal(parseText('GEOMEAN(2, 3)', { language: excelDecimal }), {
      language: excelDecimal,
      scale: 6,
      rounding: 'halfEven',
    });
    expect(root.detailed()).toEqual({ value: expect.anything(), exact: false });
    expect(root().toString()).toBe('2.449490');
  });

  it('a step that cannot be exact needs a rounding mode', () => {
    const third = evaluateDecimal('AVERAGE(1, 1, 2)', { language: excelDecimal });
    expect(isFailure(third) && third.cause).toBeInstanceOf(RoundingNecessaryError);
    expect(orThrow(evaluateDecimal('GEOMEAN(2, 8)', { language: excelDecimal })).toString()).toBe(
      '4.00000000000000000000',
    );
  });

  it('PERMUT counts its result digits against the digits budget', () => {
    expect(rationalCell('PERMUT(30, 30)')).toBe('265252859812191058636308480000000');
    const huge = evaluateRational('PERMUT(100000, 50000)', { language: excelRational });
    expect(huge).toMatchObject({ code: 'expr.over_budget' });
    const power = evaluateDecimal('PERMUTATIONA(10, 100000)', { language: excelDecimal });
    expect(power).toMatchObject({ code: 'expr.over_budget' });
  });

  it('leave every distribution and shape statistic out: not-in-domain at compile, no float fallback', () => {
    for (const formula of ['NORM.DIST(1, 0, 1, TRUE)', 'SKEW(1, 2, 4)', 'GAMMA(2)', 'FISHER(0.5)']) {
      expect(() =>
        compileDecimal(parseText(formula, { language: excelDecimal }), { language: excelDecimal }),
      ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
    }
    expect(rationalCell('STDEV.S(1, 2)')).toBeUndefined();
    expect(Object.keys(statisticalRational).every(name => name in statisticalDecimal)).toBe(true);
  });

  it('Decimal equals Rational on every function both implement', async () => {
    const shared = Object.keys(statisticalRational).filter(name => name !== 'PERMUT' && name !== 'PERMUTATIONA');
    const values = fc.array(fc.integer({ min: -500, max: 500 }), { minLength: 2, maxLength: 8 });
    await fc.assert(
      fc.property(values, fc.constantFrom(...shared), (ints, name) => {
        const args = ints.map(n => (n / 4).toString());
        const formula =
          name === 'STANDARDIZE' ? `STANDARDIZE(${args[0]}, ${args[1]}, 3)` : `${name}(${args.join(', ')})`;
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
});

/** x = INV(p, …) and DIST(x, …) gives p back. */
function roundTrip(inverse: string, dist: (x: number) => string): void {
  const x = cell(inverse);
  if (typeof x !== 'number') throw new TypeError(`${inverse} gave ${String(x)}`);
  expect(cell(dist(x))).toBeCloseTo(Number(/\(([^,)]+)/.exec(inverse)?.[1]), 9);
}

describe('every inverse undoes its distribution', () => {
  const p = fc.double({ min: 0.001, max: 0.999, noNaN: true });
  const df = fc.integer({ min: 1, max: 60 });
  const shape = fc.double({ min: 0.5, max: 20, noNaN: true });

  it('NORM, LOGNORM and T', async () => {
    await fc.assert(
      fc.property(p, df, (q, n) => {
        roundTrip(`NORM.INV(${q}, 3, 2)`, x => `NORM.DIST(${x}, 3, 2, TRUE)`);
        roundTrip(`NORM.S.INV(${q})`, x => `NORM.S.DIST(${x}, TRUE)`);
        roundTrip(`LOGNORM.INV(${q}, 1, 0.5)`, x => `LOGNORM.DIST(${x}, 1, 0.5, TRUE)`);
        roundTrip(`T.INV(${q}, ${n})`, x => `T.DIST(${x}, ${n}, TRUE)`);
        roundTrip(`T.INV.2T(${q}, ${n})`, x => `T.DIST.2T(${x}, ${n})`);
      }),
      { numRuns: 100 },
    );
  });

  it('CHISQ, F, GAMMA and BETA, both tails', async () => {
    await fc.assert(
      fc.property(p, df, df, shape, shape, (q, n, m, a, b) => {
        roundTrip(`CHISQ.INV(${q}, ${n})`, x => `CHISQ.DIST(${x}, ${n}, TRUE)`);
        roundTrip(`CHISQ.INV.RT(${q}, ${n})`, x => `CHISQ.DIST.RT(${x}, ${n})`);
        roundTrip(`F.INV(${q}, ${n}, ${m})`, x => `F.DIST(${x}, ${n}, ${m}, TRUE)`);
        roundTrip(`F.INV.RT(${q}, ${n}, ${m})`, x => `F.DIST.RT(${x}, ${n}, ${m})`);
        roundTrip(`GAMMA.INV(${q}, ${a}, ${b})`, x => `GAMMA.DIST(${x}, ${a}, ${b}, TRUE)`);
        roundTrip(`BETA.INV(${q}, ${a}, ${b}, -1, 2)`, x => `BETA.DIST(${x}, ${a}, ${b}, TRUE, -1, 2)`);
      }),
      { numRuns: 100 },
    );
  });

  it('FISHERINV undoes FISHER', async () => {
    await fc.assert(
      fc.property(fc.double({ min: -0.99, max: 0.99, noNaN: true }), x => {
        expect(cell(`FISHERINV(FISHER(${x}))`)).toBeCloseTo(x, 12);
      }),
    );
  });

  it('BINOM.INV is the smallest count whose cumulative probability reaches alpha', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 80 }), p, p, (n, chance, alpha) => {
        const k = cell(`BINOM.INV(${n}, ${chance}, ${alpha})`);
        if (typeof k !== 'number') throw new TypeError(`BINOM.INV gave ${String(k)}`);
        expect(Number(cell(`BINOM.DIST(${k}, ${n}, ${chance}, TRUE)`))).toBeGreaterThanOrEqual(alpha);
        if (k > 0) expect(Number(cell(`BINOM.DIST(${k - 1}, ${n}, ${chance}, TRUE)`))).toBeLessThan(alpha);
      }),
    );
  });
});
