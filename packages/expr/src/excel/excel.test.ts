/**
 * The Excel language core: its rules, its bound domains and its error values.
 * The function tables are filled per category; these tests hold for any of
 * them. Operator rules: https://support.microsoft.com/en-us/office/calculation-operators-and-precedence-in-excel-48be406d-4975-4d31-b2b8-7af9e0e2878a
 */
import type { Decimal } from '@arki/math/decimal';
import { isFailure, orThrow } from '@arki/failure';
import { decimal } from '@arki/math/decimal';
import { DivisionByZeroError, InvalidArgumentError } from '@arki/math/errors';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { ExcelConstant, ExcelErrorValue, ExcelFunction } from './index.js';
import { bindDecimal } from '../bindings.js';
import { compile as compileDecimal, evaluate as evaluateDecimal } from '../decimal.js';
import { compile, evaluate } from '../float.js';
import { defineLanguage } from '../language.js';
import { parse, parseText } from '../parser.js';
import { print } from '../print.js';
import { evaluate as evaluateRational } from '../rational.js';
import { compatibilityNames } from './compatibility/names.js';
import { excel as excelDecimal } from './decimal.js';
import { engineeringNames } from './engineering/names.js';
import { financialNames } from './financial/names.js';
import { excel as excelFloat } from './float.js';
import { EXCEL_ERROR_VALUES, excel, ExcelError, excelError } from './index.js';
import { mathTrigNames } from './math-trig/names.js';
import { excel as excelRational } from './rational.js';
import { statisticalNames } from './statistical/names.js';

function total(args: readonly Decimal[]): Decimal {
  return args.reduce((sum, value) => sum.plus(value), decimal(0));
}

/** The Excel value a failed evaluation shows, or the number. */
function cell(result: number | Parameters<typeof excelError>[0]): number | ExcelErrorValue | undefined {
  return typeof result === 'number' ? result : excelError(result);
}

describe('the excel language', () => {
  it('registers each category name once: a name in two categories would silently drop one table', () => {
    const categories = [mathTrigNames, statisticalNames, financialNames, engineeringNames, compatibilityNames];
    const count = categories.map(names => Object.keys(names).length).reduce((total, size) => total + size, 0);
    expect(excel.functionNames()).toHaveLength(count);
    expect(excel.constantNames()).toEqual(['FALSE', 'TRUE']);
  });

  it('uses the spreadsheet rules', () => {
    expect(excel.rules).toEqual({
      case: 'insensitive',
      dottedNames: true,
      power: 'left',
      negation: 'before-power',
      variablesShadowFunctions: true,
    });
    expect(print(parseText('true + False', { language: excel }))).toBe('TRUE + FALSE');
  });

  it('the bound languages read the same names as the names-only one', () => {
    for (const bound of [excelFloat, excelDecimal, excelRational]) {
      expect(bound.functionNames()).toEqual(excel.functionNames());
      expect(print(parseText('-2^2 + true', { language: bound }))).toBe('(-2)^2 + TRUE');
    }
    expect([excelFloat.bound, excelDecimal.bound, excelRational.bound, excel.bound]).toEqual([
      'float',
      'decimal',
      'rational',
      undefined,
    ]);
  });
});

describe('operators follow Excel', () => {
  it('evaluates -2^2 = 4, 2^3^2 = 64 and TRUE = 1 in every domain', () => {
    expect(evaluate('-2^2 + 2^3^2 + TRUE', { language: excelFloat })).toBe(69);
    expect(orThrow(evaluateDecimal('-2^2 + 2^3^2 + true', { language: excelDecimal })).toString()).toBe('69');
    expect(orThrow(evaluateRational('-2^2 + 2^3^2 + FALSE', { language: excelRational })).toString()).toBe('68');
  });

  it('has no value for 0^0 (#NUM!), and 0 to a negative power is #DIV/0!', () => {
    expect(cell(evaluate('0^0', { language: excelFloat }))).toBe('#NUM!');
    expect(cell(evaluate('0^-1', { language: excelFloat }))).toBe('#DIV/0!');
    const decimalZero = evaluateDecimal('0^0', { language: excelDecimal });
    expect(isFailure(decimalZero) ? excelError(decimalZero) : decimalZero).toBe('#NUM!');
    const rationalZero = evaluateRational('0^0', { language: excelRational });
    expect(isFailure(rationalZero) ? excelError(rationalZero) : rationalZero).toBe('#NUM!');
    // scientific keeps 0^0 = 1.
    expect(evaluate('0^0')).toBe(1);
  });

  it('marks 0^0 as a gap when sampling, like any point with no value', () => {
    const f = compile(parseText('x^0', { language: excelFloat }), {
      language: excelFloat,
      variables: ['x'],
    });
    expect([...f.sample(new Float64Array([0, 2]), new Float64Array(2))]).toEqual([Number.NaN, 1]);
    expect(() => f.at(0)).toThrow(ExcelError);
  });
});

describe('excelError', () => {
  it('maps each failure to the value Excel shows', () => {
    expect(cell(evaluate('1/0', { language: excelFloat }))).toBe('#DIV/0!');
    expect(cell(evaluate('FOO(1)', { language: excelFloat }))).toBe('#NAME?');
    expect(cell(evaluate('x + 1', { language: excelFloat }))).toBe('#NAME?');
    expect(cell(evaluate('10^400', { language: excelFloat }))).toBe('#NUM!');
    expect(excelError(new ExcelError('#N/A', 'no mode'))).toBe('#N/A');
    expect(excelError(new DivisionByZeroError('x'))).toBe('#DIV/0!');
    expect(excelError(new InvalidArgumentError('x'))).toBe('#NUM!');
  });

  it('has no Excel value for an over-budget formula or a missing rounding mode', () => {
    expect(cell(evaluate('1+1', { language: excelFloat, limits: { length: 1 } }))).toBeUndefined();
    const third = evaluateDecimal('1/3', { language: excelDecimal });
    expect(isFailure(third) ? excelError(third) : third).toBeUndefined();
  });

  it('carries a documented code', () => {
    const error = new ExcelError('#NUM!', 'test');
    expect(error.code).toBe('ARKI_EXPR_E001');
    expect(EXCEL_ERROR_VALUES).toContain(error.value);
  });
});

describe('bound languages', () => {
  it('a domain handed another domain’s language throws: that is a bug, not bad input', () => {
    // compile reads typed values the caller built, so misuse throws.
    expect(() =>
      // @ts-expect-error a decimal-bound language does not type-check in the float domain
      compile(parseText('1', { language: excelDecimal }), {
        language: excelDecimal,
      }),
    ).toThrow(InvalidArgumentError);
    expect(() =>
      // @ts-expect-error a float-bound language does not type-check in the decimal domain
      compileDecimal(parseText('1', { language: excelFloat }), {
        language: excelFloat,
      }),
    ).toThrow(/bound to float/);
  });

  // A two-function language bound to Decimal: one variadic function, one left out.
  const money = defineLanguage({
    functions: { TOTAL: { arity: [1, 255], cost: 3 }, SPREAD: { arity: 1 } },
  });
  const moneyDecimal = bindDecimal(money, {
    functions: { TOTAL: { variadic: total } },
    constants: {},
  });

  it('runs a variadic library function with exact values', () => {
    expect(orThrow(evaluateDecimal('TOTAL(0.1, 0.2, 0.3)', { language: moneyDecimal })).toString()).toBe('0.6');
    const f = compileDecimal(parseText('TOTAL(a, b)', { language: moneyDecimal }), {
      language: moneyDecimal,
      variables: ['a', 'b'],
    });
    expect(String(f({ a: '0.1', b: '0.2' }))).toBe('0.3');
  });

  it('a function the table leaves out is not-in-domain at compile, never a float fallback', () => {
    expect(() =>
      compileDecimal(parseText('SPREAD(1)', { language: moneyDecimal }), {
        language: moneyDecimal,
      }),
    ).toThrow(expect.objectContaining({ code: 'not-in-domain' }));
  });

  it('counts a bound function’s cost against the steps budget', () => {
    const over = evaluateDecimal('TOTAL(1)', {
      language: moneyDecimal,
      limits: { steps: 3 },
    });
    expect(over).toMatchObject({ code: 'expr.over_budget' });
    expect(
      orThrow(
        evaluateDecimal('TOTAL(1)', {
          language: moneyDecimal,
          limits: { steps: 4 },
        }),
      ).toString(),
    ).toBe('1');
  });

  it('a bound language needs no functions option, and the parse keeps working without one', () => {
    expect(parse('sum', { language: excel })).toMatchObject({ version: 2 });
  });
});

describe('types', () => {
  it('names come from the tables, written once', () => {
    expectTypeOf<ExcelConstant>().toEqualTypeOf<'TRUE' | 'FALSE'>();
    expectTypeOf(excel.functionNames()).toEqualTypeOf<ExcelFunction[]>();
    expectTypeOf<ExcelErrorValue>().toEqualTypeOf<(typeof EXCEL_ERROR_VALUES)[number]>();
    expectTypeOf(excelDecimal.bound).toEqualTypeOf<'decimal'>();
  });
});
