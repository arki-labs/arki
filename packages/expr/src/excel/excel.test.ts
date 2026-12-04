/**
 * The Excel language core: its rules, its bound domains and its error values.
 * The function tables are filled per category; these tests hold for any of
 * them. Operator rules: https://support.microsoft.com/en-us/office/calculation-operators-and-precedence-in-excel-48be406d-4975-4d31-b2b8-7af9e0e2878a
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';
import { isFailure, orThrow } from '@arki/failure';
import { decimal } from '@arki/math/decimal';
import { DivisionByZeroError, InvalidArgumentError, NumericRangeError } from '@arki/math/errors';
import { ratio } from '@arki/math/rational';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { BoundLanguage } from '../language.js';
import type { ExcelConstant, ExcelErrorValue, ExcelFunction } from './index.js';
import { bindDecimal, bindFloat, bindRational } from '../bindings.js';
import { compile as compileDecimal, evaluate as evaluateDecimal } from '../decimal.js';
import { compile, evaluate } from '../float.js';
import { defineLanguage } from '../language.js';
import { parse, parseText } from '../parser.js';
import { print } from '../print.js';
import { compile as compileRational, evaluate as evaluateRational } from '../rational.js';
import { compatibilityNames } from './compatibility/names.js';
import { excel as excelDecimal } from './decimal.js';
import { engineeringNames } from './engineering/names.js';
import { financialNames } from './financial/names.js';
import { excel as excelFloat } from './float.js';
import { EXCEL_ERROR_VALUES, excel, excelDomains, ExcelError, excelError } from './index.js';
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
      arrayConstants: true,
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
    expect(parse('sum', { language: excel })).toMatchObject({ version: 3 });
  });
});

describe('a language built with extends from a bound one', () => {
  // DOUBLE is bound in every domain; TRIPLE only in float, so it is not-in-domain in the exact ones.
  const base = defineLanguage({
    rules: { case: 'insensitive' },
    functions: { DOUBLE: { arity: 1 }, TRIPLE: { arity: 1 } },
  });
  const baseFloat = bindFloat(base, { functions: { DOUBLE: x => 2 * x, TRIPLE: x => 3 * x }, constants: {} });
  const baseDecimal = bindDecimal(base, { functions: { DOUBLE: { unary: x => x.times(2) } }, constants: {} });
  const baseRational = bindRational(base, {
    functions: { DOUBLE: { unary: x => x.times(ratio(2)) } },
    constants: {},
  });
  const half = { arity: 1 } as const;

  it('keeps the bound functions in float; only the new name needs code', () => {
    const extended = defineLanguage({ extends: baseFloat, functions: { HALF: half } });
    expect(extended.bound).toBe('float');
    expect(evaluate('double(3) + TRIPLE(1) + HALF(8)', { language: extended, functions: { HALF: x => x / 2 } })).toBe(
      13,
    );
  });

  it('keeps the bound functions in Decimal, and a function the table leaves out stays not-in-domain', () => {
    const extended = defineLanguage({ extends: baseDecimal, functions: { HALF: half } });
    const functions = { HALF: (x: Decimal) => x.dividedBy(2) };
    expect(orThrow(evaluateDecimal('DOUBLE(0.1) + HALF(0.5)', { language: extended, functions })).toString()).toBe(
      '0.45',
    );
    expect(() => compileDecimal(parseText('TRIPLE(1)', { language: extended }), { language: extended, functions })).toThrow(
      expect.objectContaining({ code: 'not-in-domain' }),
    );
  });

  it('keeps the bound functions in Rational', () => {
    const extended = defineLanguage({ extends: baseRational, functions: { HALF: half } });
    const functions = { HALF: (x: Rational) => x.dividedBy(ratio(2)) };
    expect(orThrow(evaluateRational('DOUBLE(1/3) + HALF(1)', { language: extended, functions })).toString()).toBe(
      '7/6',
    );
  });

  it('keeps Excel’s constants and its 0^0 rule, and an extension of the extension still carries them', () => {
    const once = defineLanguage({ extends: excelFloat, functions: { HALF: half } });
    const twice = defineLanguage({ extends: once, constants: { BONUS: {} } });
    const functions = { HALF: (x: number) => x / 2 };
    expect(evaluate('HALF(TRUE * 4) + BONUS', { language: twice, functions, constants: { BONUS: 5 } })).toBe(7);
    expect(cell(evaluate('0^0', { language: twice, functions, constants: { BONUS: 5 } }))).toBe('#NUM!');
    expect(orThrow(evaluateRational('TRUE + 1', { language: defineLanguage({ extends: excelRational }) })).toString()).toBe(
      '2',
    );
  });

  it('a new name with no code is the host’s missing implementation, not not-in-domain', () => {
    const extended = defineLanguage({ extends: baseFloat, functions: { HALF: half } });
    // @ts-expect-error HALF is the extension's own name: options.functions must implement it
    expect(() => compile(parseText('HALF(1)', { language: extended }), { language: extended })).toThrow(
      /pass it in options.functions/,
    );
    const rational = defineLanguage({ extends: baseRational, functions: { HALF: half } });
    // @ts-expect-error the same holds in an exact domain
    expect(() => compileRational(parseText('HALF(1)', { language: rational }), { language: rational })).toThrow(
      /pass it in options.functions/,
    );
  });

  it('stays bound to its domain: another domain rejects it', () => {
    const extended = defineLanguage({ extends: baseFloat });
    // @ts-expect-error a float-bound language does not type-check in the decimal domain
    expect(() => compileDecimal(parseText('1', { language: extended }), { language: extended })).toThrow(
      /bound to float/,
    );
  });

  it('types: carries the base names, adds the new ones as host names', () => {
    const extended = defineLanguage({ extends: baseFloat, functions: { HALF: half } });
    expectTypeOf(extended).toEqualTypeOf<
      BoundLanguage<'DOUBLE' | 'TRIPLE' | 'HALF', never, 'float', 'DOUBLE' | 'TRIPLE', never>
    >();
    expectTypeOf(defineLanguage({ extends: excelDecimal })).toEqualTypeOf<
      BoundLanguage<ExcelFunction, ExcelConstant, 'decimal', ExcelFunction, ExcelConstant>
    >();
    expectTypeOf(defineLanguage({ extends: base, functions: { HALF: half } }).bound).toEqualTypeOf<
      string | undefined
    >();
  });
});

function naOnOne(x: number): number {
  if (x === 1) throw new ExcelError('#N/A', 'no value');
  return x;
}

function rangeOnTwo(x: number): number {
  if (x === 2) throw new NumericRangeError('too big');
  return x;
}

describe('sampling an Excel formula', () => {
  // Extends the bound float language: its gap rule covers the host functions too.
  const withFail = defineLanguage({ extends: excelFloat, functions: { FAIL: { arity: 1 } } });
  const sampled = (fail: (x: number) => number): number[] => {
    const f = compile(parseText('FAIL(x)', { language: withFail }), {
      language: withFail,
      variables: ['x'],
      functions: { FAIL: fail },
    });
    return [...f.sample(new Float64Array([1, 2]), new Float64Array(2))];
  };

  it('marks every point where Excel shows an error value as a gap', () => {
    expect(sampled(naOnOne)).toEqual([Number.NaN, 2]);
    // A math error Excel shows as #NUM! is a gap too, not only ExcelError.
    expect(sampled(rangeOnTwo)).toEqual([1, Number.NaN]);
  });

  it('f.at and evaluate still report the error', () => {
    const fail = (): number => {
      throw new ExcelError('#N/A', 'no value');
    };
    const f = compile(parseText('FAIL(x)', { language: withFail }), {
      language: withFail,
      variables: ['x'],
      functions: { FAIL: fail },
    });
    expect(() => f.at(1)).toThrow(ExcelError);
    expect(cell(evaluate('FAIL(1)', { language: withFail, functions: { FAIL: fail } }))).toBe('#N/A');
  });

  it('an error with no Excel value is a bug and still ends the sampling', () => {
    expect(() =>
      sampled(() => {
        throw new TypeError('host bug');
      }),
    ).toThrow(TypeError);
  });
});

describe('excelDomains', () => {
  it('lists, per function, exactly the domains whose compile accepts it', () => {
    for (const name of excel.functionNames()) {
      const spec = excel.functionSpec(name);
      const call = `${name}(${Array.from({ length: spec?.arity[0] ?? 0 }, () => '1').join(', ')})`;
      const accepted = [
        ['float', () => compile(parseText(call, { language: excelFloat }), { language: excelFloat })],
        ['decimal', () => compileDecimal(parseText(call, { language: excelDecimal }), { language: excelDecimal })],
        [
          'rational',
          () => compileRational(parseText(call, { language: excelRational }), { language: excelRational }),
        ],
      ] as const;
      const domains = accepted.filter(([, build]) => {
        try {
          build();
          return true;
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'not-in-domain') return false;
          throw error;
        }
      });
      expect(excelDomains(name), name).toEqual(domains.map(([domain]) => domain));
      expect(excelDomains(name.toLowerCase()), name).toEqual(excelDomains(name));
    }
  });

  it('is empty for a name Excel’s language lacks, and for a constant', () => {
    expect(excelDomains('NOPE')).toEqual([]);
    expect(excelDomains('TRUE')).toEqual([]);
  });

  it('types: the domains come from the bound languages', () => {
    expectTypeOf(excelDomains('SUM')).toEqualTypeOf<('float' | 'decimal' | 'rational')[]>();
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
