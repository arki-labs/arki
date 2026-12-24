/**
 * The compatibility names are the modern statistical functions under their
 * Excel 2007 names. These tests hold each old name to its twin on varied
 * arguments, in every domain, and state the few rules where the old name
 * differs: TDIST picks a tail and rejects a negative x, and the names without
 * a `cumulative` flag fix it.
 */
import { isFailure } from '@arki/failure';
import * as fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { compile as compileRational, evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import type { ExcelErrorValue, ExcelFunction } from '../index.js';
import { excelDomains, excelError } from '../index.js';
import { excel as excelRational } from '../rational.js';
import type { compatibilityDecimal } from './decimal.js';
import { compatibilityFloat } from './float.js';
import { compatibilityNames } from './names.js';
import type { compatibilityRational } from './rational.js';

/** The number, the Excel error value of a failed float evaluation, or `undefined` for any other failure. */
function cell(formula: string): number | ExcelErrorValue | undefined {
  const result = evaluate(formula, { language: excelFloat });
  return typeof result === 'number' ? result : excelError(result);
}

/** The message of the error a failed evaluation carries, in any domain. */
function messageOf(result: unknown): string {
  if (!isFailure(result) || !(result.cause instanceof Error)) throw new Error('expected a failure with a cause');
  return result.cause.message;
}

function floatMessage(formula: string): string {
  return messageOf(evaluate(formula, { language: excelFloat }));
}

function decimalCell(formula: string): string | undefined {
  const result = evaluateDecimal(formula, { language: excelDecimal, scale: 20, rounding: 'halfEven' });
  return isFailure(result) ? (excelError(result) ?? result.code) : result.toString();
}

function rationalCell(formula: string): string | undefined {
  const result = evaluateRational(formula, { language: excelRational });
  return isFailure(result) ? (excelError(result) ?? result.code) : result.toString();
}

/** Each old name, its arity, and the twin's formula for the same arguments. */
const TWINS: readonly (readonly [old: string, arity: readonly [number, number], twin: (args: string) => string])[] = [
  ['STDEV', [1, 6], args => `STDEV.S(${args})`],
  ['STDEVP', [1, 6], args => `STDEV.P(${args})`],
  ['VAR', [1, 6], args => `VAR.S(${args})`],
  ['VARP', [1, 6], args => `VAR.P(${args})`],
  ['MODE', [1, 6], args => `MODE.SNGL(${args})`],
  ['NORMDIST', [4, 4], args => `NORM.DIST(${args})`],
  ['NORMINV', [3, 3], args => `NORM.INV(${args})`],
  ['NORMSDIST', [1, 1], args => `NORM.S.DIST(${args}, TRUE)`],
  ['NORMSINV', [1, 1], args => `NORM.S.INV(${args})`],
  ['TINV', [2, 2], args => `T.INV.2T(${args})`],
  ['CHIDIST', [2, 2], args => `CHISQ.DIST.RT(${args})`],
  ['CHIINV', [2, 2], args => `CHISQ.INV.RT(${args})`],
  ['FDIST', [3, 3], args => `F.DIST.RT(${args})`],
  ['FINV', [3, 3], args => `F.INV.RT(${args})`],
  ['BETAINV', [3, 5], args => `BETA.INV(${args})`],
  ['BINOMDIST', [4, 4], args => `BINOM.DIST(${args})`],
  ['CRITBINOM', [3, 3], args => `BINOM.INV(${args})`],
  ['EXPONDIST', [3, 3], args => `EXPON.DIST(${args})`],
  ['GAMMADIST', [4, 4], args => `GAMMA.DIST(${args})`],
  ['GAMMAINV', [3, 3], args => `GAMMA.INV(${args})`],
  ['LOGINV', [3, 3], args => `LOGNORM.INV(${args})`],
  ['LOGNORMDIST', [3, 3], args => `LOGNORM.DIST(${args}, TRUE)`],
  ['NEGBINOMDIST', [3, 3], args => `NEGBINOM.DIST(${args}, FALSE)`],
  ['HYPGEOMDIST', [4, 4], args => `HYPGEOM.DIST(${args}, FALSE)`],
  ['POISSON', [3, 3], args => `POISSON.DIST(${args})`],
  ['WEIBULL', [4, 4], args => `WEIBULL.DIST(${args})`],
  ['CONFIDENCE', [3, 3], args => `CONFIDENCE.NORM(${args})`],
];

/** BETADIST puts the twin's `cumulative` flag between beta and the bounds; TDIST is tested by tail below. */
function betaTwin(args: readonly number[]): string {
  const [x, alpha, beta, ...bounds] = args;
  return `BETA.DIST(${[x, alpha, beta, 'TRUE', ...bounds].join(', ')})`;
}

/** Arguments that land inside and outside the functions' domains: counts, probabilities, any real. */
const argument = fc.oneof(
  fc.integer({ min: -2, max: 30 }),
  fc.double({ min: 0, max: 1, noNaN: true }),
  fc.double({ min: -3, max: 40, noNaN: true }),
);

function argumentsOf([min, max]: readonly [number, number]) {
  return fc.array(argument, { minLength: min, maxLength: max });
}

/** The array names and their twins; each takes the twin's array arguments unchanged. */
const ARRAY_TWINS = [
  ['PERCENTILE', 'PERCENTILE.INC'],
  ['PERCENTRANK', 'PERCENTRANK.INC'],
  ['QUARTILE', 'QUARTILE.INC'],
  ['COVAR', 'COVARIANCE.P'],
  ['CHITEST', 'CHISQ.TEST'],
  ['FTEST', 'F.TEST'],
  ['TTEST', 'T.TEST'],
  ['ZTEST', 'Z.TEST'],
] as const;

/** An array constant of 1 to 6 quarters, some negative, some repeated, now and then TRUE or FALSE. */
const arrayText = fc
  .array(
    fc.oneof(
      { weight: 6, arbitrary: fc.integer({ min: -12, max: 12 }).map(n => `${n / 4}`) },
      { weight: 1, arbitrary: fc.constantFrom('TRUE', 'FALSE') },
    ),
    { minLength: 1, maxLength: 6 },
  )
  .map(values => `{${values.join(',')}}`);

/** Arguments for an array name: its arrays, then scalars inside and outside the documented ranges. */
function arrayArguments(old: (typeof ARRAY_TWINS)[number][0]): fc.Arbitrary<string> {
  const scalar = fc.oneof(fc.integer({ min: -1, max: 5 }), fc.double({ min: -0.5, max: 1.5, noNaN: true }));
  switch (old) {
    case 'PERCENTILE':
    case 'QUARTILE': {
      return fc.tuple(arrayText, scalar).map(args => args.join(', '));
    }
    case 'PERCENTRANK':
    case 'ZTEST': {
      return fc
        .tuple(arrayText, scalar, fc.option(scalar, { nil: undefined }))
        .map(args => args.filter(arg => arg !== undefined).join(', '));
    }
    case 'TTEST': {
      return fc.tuple(arrayText, arrayText, scalar, scalar).map(args => args.join(', '));
    }
    default: {
      return fc.tuple(arrayText, arrayText).map(args => args.join(', '));
    }
  }
}

describe('the compatibility names', () => {
  it('lists the 29 phase-1 names and the 8 array names, each with a float implementation', () => {
    expect(Object.keys(compatibilityNames)).toHaveLength(37);
    expect(Object.keys(compatibilityFloat).toSorted()).toEqual(Object.keys(compatibilityNames).toSorted());
    const arrayNames = new Set<string>(ARRAY_TWINS.map(([old]) => old));
    expect(TWINS.map(([old]) => old).toSorted()).toEqual(
      Object.keys(compatibilityNames)
        .filter(name => name !== 'TDIST' && name !== 'BETADIST' && !arrayNames.has(name))
        .toSorted(),
    );
  });

  it('are Excel function names of the language', () => {
    expectTypeOf<'NORMSDIST'>().toExtend<ExcelFunction>();
    expectTypeOf<Extract<keyof typeof compatibilityNames, string>>().toExtend<ExcelFunction>();
    expectTypeOf<keyof typeof compatibilityRational>().toEqualTypeOf<keyof typeof compatibilityNames>();
    expectTypeOf<keyof typeof compatibilityDecimal>().toEqualTypeOf<keyof typeof compatibilityNames>();
  });

  it('reads any case', () => {
    expect(cell('normsdist(0)')).toBe(0.5);
    expect(cell('Varp(2, 4, 4, 4, 5, 5, 7, 9)')).toBe(4);
  });
});

describe('each old name equals its modern twin', () => {
  it.each(TWINS)('%s, on varied arguments, value or error value alike (float)', async (old, arity, twin) => {
    await fc.assert(
      fc.property(argumentsOf(arity), args => {
        const text = args.join(', ');
        expect(cell(`${old}(${text})`)).toBe(cell(twin(text)));
      }),
      { numRuns: 60 },
    );
  });

  it('BETADIST is the cumulative BETA.DIST, with or without the bounds', async () => {
    await fc.assert(
      fc.property(argumentsOf([3, 5]), args => {
        expect(cell(`BETADIST(${args.join(', ')})`)).toBe(cell(betaTwin(args)));
      }),
      { numRuns: 60 },
    );
  });

  it('TDIST is T.DIST.RT for one tail and T.DIST.2T for two, for x >= 0', async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 40, noNaN: true }), fc.integer({ min: -1, max: 200 }), (x, df) => {
        expect(cell(`TDIST(${x}, ${df}, 1)`)).toBe(cell(`T.DIST.RT(${x}, ${df})`));
        expect(cell(`TDIST(${x}, ${df}, 2)`)).toBe(cell(`T.DIST.2T(${x}, ${df})`));
      }),
      { numRuns: 60 },
    );
  });

  it('lives in the same domains as its twin', () => {
    for (const [old, , twin] of TWINS) {
      expect(excelDomains(old), old).toEqual(excelDomains(twin('').replace(/\(.*$/, '')));
    }
    expect(excelDomains('stdev')).toEqual(['float', 'decimal']);
    expect(excelDomains('VAR')).toEqual(['float', 'decimal', 'rational']);
    expect(excelDomains('TDIST')).toEqual(['float']);
    expect(excelDomains('BETADIST')).toEqual(['float']);
  });

  it('gives the same Decimal and Rational value as its twin, error values included', async () => {
    const value = fc.oneof(fc.integer({ min: -50, max: 50 }), fc.constantFrom(0.5, 1.25, -2.75, 3.1));
    await fc.assert(
      fc.property(fc.array(value, { minLength: 1, maxLength: 6 }), values => {
        const text = values.join(', ');
        for (const [old, twin] of [
          ['STDEV', 'STDEV.S'],
          ['STDEVP', 'STDEV.P'],
          ['VAR', 'VAR.S'],
          ['VARP', 'VAR.P'],
          ['MODE', 'MODE.SNGL'],
        ] as const) {
          expect(decimalCell(`${old}(${text})`)).toBe(decimalCell(`${twin}(${text})`));
        }
        for (const [old, twin] of [
          ['VAR', 'VAR.S'],
          ['VARP', 'VAR.P'],
          ['MODE', 'MODE.SNGL'],
        ] as const) {
          expect(rationalCell(`${old}(${text})`)).toBe(rationalCell(`${twin}(${text})`));
        }
      }),
      { numRuns: 60 },
    );
  });
});

/** The list names and their twins: each value position takes an array constant, as the twin's does. */
const LIST_TWINS = [
  ['STDEV', 'STDEV.S'],
  ['STDEVP', 'STDEV.P'],
  ['VAR', 'VAR.S'],
  ['VARP', 'VAR.P'],
  ['MODE', 'MODE.SNGL'],
] as const;

/** One to three list arguments, each an array constant (TRUE and FALSE now and then) or a typed number. */
const listArguments = fc
  .array(fc.oneof(arrayText, fc.integer({ min: -3, max: 3 }).map(String)), { minLength: 1, maxLength: 3 })
  .map(args => args.join(', '));

describe('each list name equals its modern twin on array constants', () => {
  it.each(LIST_TWINS)('%s is %s on arrays and typed values, errors alike, in every domain', async (old, twin) => {
    await fc.assert(
      fc.property(listArguments, text => {
        expect(cell(`${old}(${text})`)).toBe(cell(`${twin}(${text})`));
        expect(decimalCell(`${old}(${text})`)).toBe(decimalCell(`${twin}(${text})`));
        expect(rationalCell(`${old}(${text})`)).toBe(rationalCell(`${twin}(${text})`));
      }),
      { numRuns: 60 },
    );
  });

  it.each(LIST_TWINS)('%s: every error it shows on arrays names it, never %s', async (old, twin) => {
    await fc.assert(
      fc.property(listArguments, text => {
        const result = evaluate(`${old}(${text})`, { language: excelFloat });
        if (typeof result === 'number' || excelError(result) === undefined) return;
        expect(messageOf(result)).toMatch(new RegExp(`^#[A-Z0-9/!?]+ ${old}[ :]`));
        expect(messageOf(result)).not.toContain(twin);
      }),
      { numRuns: 40 },
    );
  });
});

describe('each array name equals its modern twin', () => {
  it.each(ARRAY_TWINS)('%s is %s on varied arrays, value or error value alike, in every domain', async (old, twin) => {
    await fc.assert(
      fc.property(arrayArguments(old), text => {
        expect(cell(`${old}(${text})`)).toBe(cell(`${twin}(${text})`));
        expect(decimalCell(`${old}(${text})`)).toBe(decimalCell(`${twin}(${text})`));
        expect(rationalCell(`${old}(${text})`)).toBe(rationalCell(`${twin}(${text})`));
      }),
      { numRuns: 60 },
    );
  });

  it.each(ARRAY_TWINS)('%s: every error it shows names it, never %s', async (old, twin) => {
    await fc.assert(
      fc.property(arrayArguments(old), text => {
        const result = evaluate(`${old}(${text})`, { language: excelFloat });
        if (typeof result === 'number' || excelError(result) === undefined) return;
        const message = messageOf(result);
        expect(message).toMatch(new RegExp(`^#[A-Z0-9/!?]+ ${old}[ :]`));
        expect(message).not.toContain(twin);
      }),
      { numRuns: 40 },
    );
  });

  it('lives in the same domains as its twin', () => {
    for (const [old, twin] of ARRAY_TWINS) expect(excelDomains(old), old).toEqual(excelDomains(twin));
    expect(excelDomains('COVAR')).toEqual(['float', 'decimal', 'rational']);
    expect(excelDomains('TTEST')).toEqual(['float']);
  });

  it('ignores TRUE and FALSE inside an array as its twin does', () => {
    expect(cell('PERCENTILE({1,TRUE,3}, 0.5)')).toBe(2);
    expect(rationalCell('QUARTILE({FALSE,1,2,3,4,5}, 1)')).toBe('2');
    expect(decimalCell('PERCENTRANK({1,TRUE,3}, 2)')).toBe('0.5');
    expect(rationalCell('COVAR({1,TRUE,3}, {1,2,4})')).toBe('3/2');
    expect(cell('TTEST({1,2,TRUE,4}, {2,3,5,6}, 2, 1)')).toBe(cell('TTEST({1,2,4}, {2,3,6}, 2, 1)'));
    expect(cell('FTEST({1,2,TRUE,4}, {2,3,5})')).toBe(cell('FTEST({1,2,4}, {2,3,5})'));
    expect(cell('CHITEST({3,5,TRUE}, {4,4,4})')).toBe(cell('CHISQ.TEST({3,5,TRUE}, {4,4,4})'));
    expect(cell('ZTEST({TRUE,FALSE}, 1)')).toBe('#N/A');
  });

  it('names the old function in Decimal and Rational too', () => {
    const settings = { language: excelDecimal, scale: 20, rounding: 'halfEven' } as const;
    expect(messageOf(evaluateDecimal('PERCENTILE({1,2}, 2)', settings))).toBe(
      '#NUM! PERCENTILE needs k from 0 to 1, got 2',
    );
    expect(messageOf(evaluateRational('COVAR({1,2}, {1})', { language: excelRational }))).toBe(
      '#N/A COVAR needs two arrays with one count of values, got 2 and 1',
    );
  });
});

describe('where the old name differs from its twin', () => {
  it('TDIST rejects a negative x (#NUM!), which T.DIST.RT accepts', () => {
    expect(cell('TDIST(-1, 5, 1)')).toBe('#NUM!');
    expect(cell('TDIST(-1, 5, 2)')).toBe('#NUM!');
    expect(cell('T.DIST.RT(-1, 5)')).toBeCloseTo(0.8183912661, 9);
  });

  it('TDIST truncates tails; any count but 1 or 2 is #NUM!', () => {
    expect(cell('TDIST(1, 5, 1.9)')).toBe(cell('T.DIST.RT(1, 5)'));
    expect(cell('TDIST(1, 5, 2.5)')).toBe(cell('T.DIST.2T(1, 5)'));
    expect(cell('TDIST(1, 5, 0)')).toBe('#NUM!');
    expect(cell('TDIST(1, 5, 3)')).toBe('#NUM!');
    expect(cell('TDIST(1, 5, -1)')).toBe('#NUM!');
  });

  it('TDIST keeps the degrees-of-freedom rule of its twins: below 1 is #NUM!', () => {
    expect(cell('TDIST(1, 0.5, 1)')).toBe('#NUM!');
  });

  it('CHIDIST and FDIST are the right tail, not the cumulative distribution', () => {
    expect(cell('CHIDIST(2, 3)')).toBeCloseTo(1 - Number(cell('CHISQ.DIST(2, 3, TRUE)')), 14);
    expect(cell('FDIST(2, 3, 4)')).toBeCloseTo(1 - Number(cell('F.DIST(2, 3, 4, TRUE)')), 14);
  });

  it('the names without a cumulative flag take no flag', () => {
    for (const formula of [
      'NORMSDIST(1, TRUE)',
      'LOGNORMDIST(4, 3.5, 1.2, TRUE)',
      'NEGBINOMDIST(10, 5, 0.25, FALSE)',
      'HYPGEOMDIST(1, 4, 8, 20, FALSE)',
      'BETADIST(2, 8, 10, TRUE, 1, 3)',
      'TDIST(1, 5)',
    ]) {
      expect(typeof evaluate(formula, { language: excelFloat }), formula).not.toBe('number');
    }
  });

  it('a distribution is not-in-domain in Decimal and Rational, and STDEV in Rational: no float fallback', () => {
    for (const formula of ['NORMSDIST(0)', 'TDIST(1, 5, 2)', 'BETADIST(0.5, 2, 3)', 'CONFIDENCE(0.05, 1, 10)']) {
      expect(() =>
        compileDecimal(parseText(formula, { language: excelDecimal }), { language: excelDecimal }),
      ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
      expect(() =>
        compileRational(parseText(formula, { language: excelRational }), { language: excelRational }),
      ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
    }
    expect(() =>
      compileRational(parseText('STDEV(1, 2, 3)', { language: excelRational }), { language: excelRational }),
    ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
    expect(decimalCell('STDEV(1, 2, 3)')).toBe('1.00000000000000000000');
  });

  it('a sample of one value has no spread: #DIV/0!, in every domain', () => {
    expect(cell('STDEV(5)')).toBe('#DIV/0!');
    expect(cell('VAR(5)')).toBe('#DIV/0!');
    expect(decimalCell('STDEV(5)')).toBe('#DIV/0!');
    expect(rationalCell('VAR(5)')).toBe('#DIV/0!');
  });
});

describe('an error names the old function the formula called, never the twin', () => {
  it('a direct alias: NORMDIST, CHIDIST, MODE, STDEV', () => {
    expect(floatMessage('NORMDIST(1, 0, 0, TRUE)')).toBe('#NUM! NORMDIST needs standard_dev greater than 0, got 0');
    expect(floatMessage('CHIDIST(-1, 2)')).toBe('#NUM! CHIDIST needs x >= 0, got -1');
    expect(floatMessage('MODE(1, 2)')).toBe('#N/A MODE found no value that occurs more than once');
    // The twin's own message names no function; the old name leads it, and the value stays #DIV/0!.
    expect(floatMessage('STDEV(5)')).toBe('#DIV/0! STDEV: variance needs more than 1 value(s), got 1');
    expect(cell('STDEV(5)')).toBe('#DIV/0!');
  });

  it('the TDIST adapter, for its own rules and for the twin it calls', () => {
    expect(floatMessage('TDIST(-1, 5, 1)')).toBe('#NUM! TDIST needs x >= 0, got -1');
    expect(floatMessage('TDIST(1, 5, 3)')).toBe('#NUM! TDIST needs tails of 1 or 2, got 3');
    expect(floatMessage('TDIST(1, 0.5, 1)')).toBe('#NUM! TDIST needs degrees of freedom from 1, got 0.5');
    expect(floatMessage('TDIST(1, 0.5, 2)')).toBe('#NUM! TDIST needs degrees of freedom from 1, got 0.5');
  });

  it('the names that fix the cumulative flag', () => {
    expect(floatMessage('LOGNORMDIST(0, 1, 1)')).toBe('#NUM! LOGNORMDIST needs x > 0, got 0');
    expect(floatMessage('NEGBINOMDIST(-1, 5, 0.25)')).toBe('#NUM! NEGBINOMDIST needs number_f >= 0, got -1');
    expect(floatMessage('BETADIST(2, 8, 10, 1, 1)')).toBe('#NUM! BETADIST needs A <= x <= B and A < B');
    expect(floatMessage('HYPGEOMDIST(5, 4, 8, 20)')).toMatch(/^#NUM! HYPGEOMDIST needs sample_s from /);
  });

  it('in Decimal and Rational too', () => {
    const decimal = evaluateDecimal('STDEV(5)', { language: excelDecimal, scale: 20, rounding: 'halfEven' });
    expect(messageOf(decimal)).toBe('#DIV/0! STDEV: a sample variance needs at least 2 values');
    expect(messageOf(evaluateRational('MODE(1, 2)', { language: excelRational }))).toBe(
      '#N/A MODE found no value that occurs more than once',
    );
  });

  it.each(TWINS)('%s: every error it shows names it, on varied arguments', async (old, arity, twin) => {
    const twinName = twin('').replace(/\(.*$/, '');
    await fc.assert(
      fc.property(argumentsOf(arity), args => {
        const result = evaluate(`${old}(${args.join(', ')})`, { language: excelFloat });
        if (typeof result === 'number' || excelError(result) === undefined) return;
        const message = messageOf(result);
        expect(message).toMatch(new RegExp(`^#[A-Z0-9/!?]+ ${old}[ :]`));
        expect(message).not.toContain(twinName);
      }),
      { numRuns: 40 },
    );
  });
});
