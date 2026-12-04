/**
 * Reference tests: every worked example on Microsoft's page for each math &
 * trigonometry function, with the page's URL above its rows. Where the page's
 * example reads worksheet cells, the cell values are written into the formula.
 * Float is compared at the digits the page shows (at most 15). Decimal and
 * Rational run the same rows wherever they implement every function in the row.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';
import { isFailure } from '@arki/failure';
import { describe, expect, it } from 'vitest';

import { evaluate as evaluateDecimal } from '../../decimal.js';
import { evaluate } from '../../float.js';
import { names } from '../../names.js';
import { parseText } from '../../parser.js';
import { evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excelError } from '../errors.js';
import { excel as excelFloat } from '../float.js';
import { excel } from '../index.js';
import { excel as excelRational } from '../rational.js';
import { mathTrigDecimal } from './decimal.js';
import { mathTrigNames } from './names.js';
import { mathTrigRational } from './rational.js';

const page = (slug: string): string => `https://support.microsoft.com/en-us/excel/functions/${slug}-function`;

/** [formula, the result the page shows] per function, keyed by the page it comes from. */
const EXAMPLES: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  [page('abs')]: [
    ['ABS(2)', '2'],
    ['ABS(-2)', '2'],
    ['ABS(-4)', '4'],
  ],
  [page('sign')]: [
    ['SIGN(10)', '1'],
    ['SIGN(4-4)', '0'],
    ['SIGN(-0.00003)', '-1'],
  ],
  [page('int')]: [
    ['INT(8.9)', '8'],
    ['INT(-8.9)', '-9'],
    ['19.5-INT(19.5)', '0.5'],
  ],
  [page('trunc')]: [
    ['TRUNC(8.9)', '8'],
    ['TRUNC(-8.9)', '-8'],
    ['TRUNC(0.45)', '0'],
  ],
  [page('exp')]: [
    ['EXP(1)', '2.718281828'],
    ['EXP(2)', '7.389056099'],
  ],
  [page('ln')]: [
    ['LN(86)', '4.4543473'],
    ['LN(2.7182818)', '1'],
    ['LN(EXP(3))', '3'],
  ],
  [page('log')]: [
    ['LOG(10)', '1'],
    ['LOG(8, 2)', '3'],
    ['LOG(86, 2.7182818)', '4.4543473'],
  ],
  [page('log10')]: [
    ['LOG10(86)', '1.934498451'],
    ['LOG10(10)', '1'],
    ['LOG10(1E5)', '5'],
    ['LOG10(10^5)', '5'],
  ],
  [page('sqrt')]: [
    ['SQRT(16)', '4'],
    ['SQRT(-16)', '#NUM!'],
    ['SQRT(ABS(-16))', '4'],
  ],
  [page('sqrtpi')]: [
    ['SQRTPI(1)', '1.772454'],
    ['SQRTPI(2)', '2.506628'],
  ],
  [page('pi')]: [
    ['PI()', '3.14159265358979'],
    ['PI()/2', '1.570796327'],
    ['PI()*(3^2)', '28.27433388'],
  ],
  [page('power')]: [
    ['POWER(5, 2)', '25'],
    ['POWER(98.6, 3.2)', '2401077.222'],
    ['POWER(4, 5/4)', '5.656854249'],
  ],
  [page('sin')]: [
    ['SIN(PI())', '1.22E-16'],
    ['SIN(PI()/2)', '1'],
    ['SIN(30*PI()/180)', '0.5'],
    ['SIN(RADIANS(30))', '0.5'],
  ],
  [page('cos')]: [
    ['COS(1.047)', '0.5001711'],
    ['COS(60*PI()/180)', '0.5'],
    ['COS(RADIANS(60))', '0.5'],
  ],
  [page('tan')]: [
    ['TAN(0.785)', '0.99920399'],
    ['TAN(45*PI()/180)', '1'],
    ['TAN(RADIANS(45))', '1'],
  ],
  [page('asin')]: [
    ['ASIN(-0.5)', '-0.523598776'],
    ['ASIN(-0.5)*180/PI()', '-30'],
    ['DEGREES(ASIN(-0.5))', '-30'],
  ],
  [page('acos')]: [
    ['ACOS(-0.5)', '2.094395102'],
    ['ACOS(-0.5)*180/PI()', '120'],
    ['DEGREES(ACOS(-0.5))', '120'],
  ],
  [page('atan')]: [
    ['ATAN(1)', '0.785398163'],
    ['ATAN(1)*180/PI()', '45'],
    ['DEGREES(ATAN(1))', '45'],
  ],
  [page('atan2')]: [
    ['ATAN2(1, 1)', '0.785398163'],
    ['ATAN2(-1, -1)', '-2.35619449'],
    ['ATAN2(-1, -1)*180/PI()', '-135'],
    ['DEGREES(ATAN2(-1, -1))', '-135'],
  ],
  [page('sinh')]: [
    ['SINH(1)', '1.175201194'],
    ['SINH(-1)', '-1.175201194'],
    ['2.868*SINH(0.0342*1.03)', '0.1010491'],
  ],
  [page('cosh')]: [
    ['COSH(4)', '27.30823284'],
    ['COSH(EXP(1))', '7.610125139'],
  ],
  [page('tanh')]: [
    ['TANH(-2)', '-0.96402758'],
    ['TANH(0)', '0'],
    ['TANH(0.5)', '0.462117157'],
  ],
  [page('asinh')]: [
    ['ASINH(-2.5)', '-1.647231146'],
    ['ASINH(10)', '2.99822295'],
  ],
  [page('acosh')]: [
    ['ACOSH(1)', '0'],
    ['ACOSH(10)', '2.993222846'],
  ],
  [page('atanh')]: [
    ['ATANH(0.76159416)', '1.00000001'],
    ['ATANH(-0.1)', '-0.100335348'],
  ],
  [page('cot')]: [
    ['COT(30)', '-0.156119952'],
    ['COT(45)', '0.617369624'],
  ],
  [page('coth')]: [['COTH(2)', '1.037314721']],
  [page('csc')]: [['CSC(15)', '1.537780562']],
  [page('csch')]: [['CSCH(1.5)', '0.469642441']],
  [page('sec')]: [['SEC(45)', '1.903594407']],
  [page('sech')]: [['SECH(45)', '5.73E-20']],
  [page('acot')]: [['ACOT(2)', '0.4636']],
  [page('acoth')]: [['ACOTH(6)', '0.168236118']],
  [page('degrees')]: [['DEGREES(PI())', '180']],
  [page('radians')]: [['RADIANS(270)', '4.712389']],
  [page('round')]: [
    ['ROUND(2.15, 1)', '2.2'],
    ['ROUND(2.149, 1)', '2.1'],
    ['ROUND(-1.475, 2)', '-1.48'],
    ['ROUND(21.5, -1)', '20'],
    ['ROUND(626.3, -3)', '1000'],
    ['ROUND(1.98, -1)', '0'],
    ['ROUND(-50.55, -2)', '-100'],
  ],
  [page('roundup')]: [
    ['ROUNDUP(3.2, 0)', '4'],
    ['ROUNDUP(76.9, 0)', '77'],
    ['ROUNDUP(3.14159, 3)', '3.142'],
    ['ROUNDUP(-3.14159, 1)', '-3.2'],
    ['ROUNDUP(31415.92654, -2)', '31500'],
  ],
  [page('rounddown')]: [
    ['ROUNDDOWN(3.2, 0)', '3'],
    ['ROUNDDOWN(76.9, 0)', '76'],
    ['ROUNDDOWN(3.14159, 3)', '3.141'],
    ['ROUNDDOWN(-3.14159, 1)', '-3.1'],
    ['ROUNDDOWN(31415.92654, -2)', '31400'],
  ],
  [page('mround')]: [
    ['MROUND(10, 3)', '9'],
    ['MROUND(-10, -3)', '-9'],
    ['MROUND(1.3, 0.2)', '1.4'],
    ['MROUND(5, -2)', '#NUM!'],
  ],
  [page('ceiling')]: [
    ['CEILING(2.5, 1)', '3'],
    ['CEILING(-2.5, -2)', '-4'],
    ['CEILING(-2.5, 2)', '-2'],
    ['CEILING(1.5, 0.1)', '1.5'],
    ['CEILING(0.234, 0.01)', '0.24'],
  ],
  [page('ceiling-math')]: [
    ['CEILING.MATH(24.3, 5)', '25'],
    ['CEILING.MATH(6.7)', '7'],
    ['CEILING.MATH(-8.1, 2)', '-8'],
    ['CEILING.MATH(-5.5, 2, -1)', '-6'],
  ],
  [page('ceiling-precise')]: [
    ['CEILING.PRECISE(4.3)', '5'],
    ['CEILING.PRECISE(-4.3)', '-4'],
    ['CEILING.PRECISE(4.3, 2)', '6'],
    ['CEILING.PRECISE(4.3, -2)', '6'],
    ['CEILING.PRECISE(-4.3, 2)', '-4'],
    ['CEILING.PRECISE(-4.3, -2)', '-4'],
  ],
  [page('iso-ceiling')]: [
    ['ISO.CEILING(4.3)', '5'],
    ['ISO.CEILING(-4.3)', '-4'],
    ['ISO.CEILING(4.3, 2)', '6'],
    ['ISO.CEILING(4.3, -2)', '6'],
    ['ISO.CEILING(-4.3, 2)', '-4'],
    ['ISO.CEILING(-4.3, -2)', '-4'],
  ],
  [page('floor')]: [
    ['FLOOR(3.7, 2)', '2'],
    ['FLOOR(-2.5, -2)', '-2'],
    ['FLOOR(2.5, -2)', '#NUM!'],
    ['FLOOR(1.58, 0.1)', '1.5'],
    ['FLOOR(0.234, 0.01)', '0.23'],
  ],
  [page('floor-math')]: [
    ['FLOOR.MATH(24.3, 5)', '20'],
    ['FLOOR.MATH(6.7)', '6'],
    ['FLOOR.MATH(-8.1, 2)', '-10'],
    ['FLOOR.MATH(-5.5, 2, -1)', '-4'],
  ],
  [page('floor-precise')]: [
    ['FLOOR.PRECISE(-3.2, -1)', '-4'],
    ['FLOOR.PRECISE(3.2, 1)', '3'],
    ['FLOOR.PRECISE(-3.2, 1)', '-4'],
    ['FLOOR.PRECISE(3.2, -1)', '3'],
    ['FLOOR.PRECISE(3.2)', '3'],
  ],
  [page('even')]: [
    ['EVEN(1.5)', '2'],
    ['EVEN(3)', '4'],
    ['EVEN(2)', '2'],
    ['EVEN(-1)', '-2'],
  ],
  [page('odd')]: [
    ['ODD(1.5)', '3'],
    ['ODD(3)', '3'],
    ['ODD(2)', '3'],
    ['ODD(-1)', '-1'],
    ['ODD(-2)', '-3'],
  ],
  [page('mod')]: [
    ['MOD(3, 2)', '1'],
    ['MOD(-3, 2)', '1'],
    ['MOD(3, -2)', '-1'],
    ['MOD(-3, -2)', '-1'],
  ],
  [page('quotient')]: [
    ['QUOTIENT(5, 2)', '2'],
    ['QUOTIENT(4.5, 3.1)', '1'],
    ['QUOTIENT(-10, 3)', '-3'],
  ],
  [page('fact')]: [
    ['FACT(5)', '120'],
    ['FACT(1.9)', '1'],
    ['FACT(0)', '1'],
    ['FACT(-1)', '#NUM!'],
    ['FACT(1)', '1'],
  ],
  [page('factdouble')]: [
    ['FACTDOUBLE(6)', '48'],
    ['FACTDOUBLE(7)', '105'],
  ],
  [page('combin')]: [['COMBIN(8, 2)', '28']],
  [page('combina')]: [
    ['COMBINA(4, 3)', '20'],
    ['COMBINA(10, 3)', '220'],
  ],
  [page('multinomial')]: [['MULTINOMIAL(2, 3, 4)', '1260']],
  [page('gcd')]: [
    ['GCD(5, 2)', '1'],
    ['GCD(24, 36)', '12'],
    ['GCD(7, 1)', '1'],
    ['GCD(5, 0)', '5'],
  ],
  [page('lcm')]: [
    ['LCM(5, 2)', '10'],
    ['LCM(24, 36)', '72'],
  ],
  [page('sum')]: [
    ['SUM(3, 2)', '5'],
    ['SUM(-5, 15, 30)', '40'],
    ['SUM(-5, 15, 30, 15)', '55'],
  ],
  [page('product')]: [
    ['PRODUCT(5, 15, 30)', '2250'],
    ['PRODUCT(5, 15, 30, 2)', '4500'],
    ['5*15*30', '2250'],
  ],
  [page('sumsq')]: [['SUMSQ(3, 4)', '25']],
  // The array functions: the page's cell ranges are written as array constants.
  [page('sumproduct')]: [['SUMPRODUCT({3,4;8,6;1,9}, {2,7;6,7;5,3})', '156']],
  [page('sumx2my2')]: [['SUMX2MY2({2, 3, 9, 1, 8, 7, 5}, {6, 5, 11, 7, 5, 4, 4})', '-55']],
  [page('sumx2py2')]: [['SUMX2PY2({2, 3, 9, 1, 8, 7, 5}, {6, 5, 11, 7, 5, 4, 4})', '521']],
  [page('sumxmy2')]: [['SUMXMY2({2, 3, 9, 1, 8, 7, 5}, {6, 5, 11, 7, 5, 4, 4})', '79']],
  // cos(π/4) from its series 1 − x²/2! + x⁴/4! − x⁶/6!; the page's cells hold =1, =-1/FACT(2), =1/FACT(4), =-1/FACT(6).
  [page('seriessum')]: [['SERIESSUM(PI()/4, 0, 2, {1, -0.5, 0.0416666666666667, -0.00138888888888889})', '0.707103']],
  [page('mdeterm')]: [
    ['MDETERM({1,3,8,5;1,3,6,1;1,1,1,0;7,3,10,2})', '88'],
    ['MDETERM({3,6,1;1,1,0;3,10,2})', '1'],
    ['MDETERM({3,6;1,1})', '-3'],
    ['MDETERM({1,3,8,5;1,3,6,1})', '#VALUE!'],
  ],
};

const ROWS = Object.entries(EXAMPLES).flatMap(([url, rows]) =>
  rows.map(([formula, shown]) => ({ url, formula, shown })),
);

/** Significant digits the page shows: `0.99920399` shows 8, `1.22E-16` shows 3, `2250` shows 4. */
function shownDigits(shown: string): number {
  const mantissa = shown.replace(/^-/, '').split(/e/i)[0] ?? '';
  const digits = mantissa.replace('.', '').replace(/^0+/, '');
  return Math.min(15, Math.max(1, digits.length));
}

/** The value at the digits the page shows, or the Excel error value. */
function asShown(value: number | string | undefined, shown: string): string | undefined {
  if (typeof value !== 'number') return value;
  if (shown.startsWith('#')) return String(value);
  // Excel shows 0 for a value below its 15-digit precision next to an integer.
  return Number(value.toPrecision(shownDigits(shown))) === Number(shown) ? shown : String(value);
}

function functionsOf(formula: string): string[] {
  return names(parseText(formula, { language: excel }), { language: excel }).functions;
}

describe('every function has examples from its Microsoft page', () => {
  it('covers each name', () => {
    const covered = new Set(ROWS.flatMap(row => functionsOf(row.formula)));
    expect(Object.keys(mathTrigNames).filter(name => !covered.has(name))).toEqual([]);
  });
});

describe('float matches the documented results', () => {
  it.each(ROWS)('$formula = $shown', ({ formula, shown }) => {
    const result = evaluate(formula, { language: excelFloat });
    expect(asShown(typeof result === 'number' ? result : excelError(result), shown)).toBe(shown);
  });
});

/** The rows a domain can run: every function in the formula is in its table. */
function rowsIn(table: Readonly<Record<string, unknown>>) {
  return ROWS.filter(row => functionsOf(row.formula).every(name => table[name] !== undefined));
}

function numberOf(result: Decimal | Rational | Parameters<typeof excelError>[0]): number | string | undefined {
  return isFailure(result) || result instanceof Error ? excelError(result) : result.toNumber();
}

describe('Decimal matches the documented results where it has the functions', () => {
  it.each(rowsIn(mathTrigDecimal))('$formula = $shown', ({ formula, shown }) => {
    const result = evaluateDecimal(formula, { language: excelDecimal, scale: 20, rounding: 'halfEven' });
    expect(asShown(numberOf(result), shown)).toBe(shown);
  });
});

describe('Rational matches the documented results where it has the functions', () => {
  it.each(rowsIn(mathTrigRational))('$formula = $shown', ({ formula, shown }) => {
    expect(asShown(numberOf(evaluateRational(formula, { language: excelRational })), shown)).toBe(shown);
  });
});
