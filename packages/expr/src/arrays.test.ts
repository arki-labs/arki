/**
 * Array constants (`{1,2;3,4}`) as function inputs, in every domain. Excel's
 * rules come from Microsoft's "Use array constants in array formulas"
 * (https://support.microsoft.com/en-gb/excel/use-array-constants-in-array-formulas):
 * `,` separates values in a row, `;` ends a row, every row has the same
 * length, and a constant holds numbers and TRUE/FALSE, never another array, a
 * formula, a function, `%` or parentheses. The real Excel functions come in
 * S8b; a test-local SUMPRODUCT and LARGE prove the core here.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';
import { isFailure, orThrow } from '@arki/failure';
import { decimal, isDecimal } from '@arki/math/decimal';
import { InvalidArgumentError } from '@arki/math/errors';
import { isRational, ratio } from '@arki/math/rational';
import * as fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { ArrayArgument, ArrayFunction } from './arrays.js';
import { withArrayConstants } from './arrays.js';
import type { ArrayNode, Node } from './ast.js';
import type { FloatTable } from './excel/tables.js';
import type { FunctionSpec, Language } from './language.js';
import { bindDecimal, bindFloat, bindRational } from './bindings.js';
import { compile as compileDecimal, evaluate as evaluateDecimal } from './decimal.js';
import { ParseError } from './errors.js';
import { ExcelError, excelError } from './excel/errors.js';
import { excel as excelFloat } from './excel/float.js';
import { excel } from './excel/language.js';
import { compile, evaluate } from './float.js';
import { fromJSON } from './json.js';
import { toLatex } from './latex.js';
import { defineLanguage, scientific } from './language.js';
import { names } from './names.js';
import { parse, parseText } from './parser.js';
import { print } from './print.js';
import { evaluate as evaluateRational } from './rational.js';
import { decimalComma, defineSyntax } from './syntax.js';

/** A test-local language: two functions that take arrays, one that does not. */
const proofNames = withArrayConstants(
  defineLanguage({
    rules: { case: 'insensitive', arrayConstants: true },
    functions: {
      SUMPRODUCT: { arity: [1, 255], arrayArguments: { from: 0 } },
      LARGE: { arity: 2, arrayArguments: [0] },
      HALF: { arity: 1 },
      LOGICALS: { arity: 1, arrayArguments: [0] },
    },
    constants: { TRUE: {}, FALSE: {} },
  }),
);

/** A scalar is a 1×1 array, as Excel reads `SUMPRODUCT(5)`. */
function asArray<T>(arg: T | ArrayArgument<T>, isValue: (value: unknown) => value is T): ArrayArgument<T> {
  return isValue(arg) ? { rows: 1, columns: 1, values: [arg], logical: [false] } : arg;
}

/**
 * SUMPRODUCT in any number type: the arrays must share one shape (Excel:
 * #VALUE! otherwise), and a TRUE or FALSE inside an array counts as 0, as in
 * Excel (`SUMPRODUCT({TRUE},{5})` is 0).
 */
function sumProduct<T>(
  arrays: readonly ArrayArgument<T>[],
  zero: T,
  plus: (a: T, b: T) => T,
  times: (a: T, b: T) => T,
): T {
  const [first, ...rest] = arrays;
  if (first === undefined) throw new ExcelError('#VALUE!', 'SUMPRODUCT needs an array');
  if (rest.some(array => array.rows !== first.rows || array.columns !== first.columns)) {
    throw new ExcelError('#VALUE!', 'SUMPRODUCT needs arrays of one size');
  }
  let sum = zero;
  const at = (array: ArrayArgument<T>, index: number): T =>
    array.logical[index] === true ? zero : (array.values[index] ?? zero);
  for (const index of first.values.keys()) {
    sum = plus(
      sum,
      rest.reduce((product, array) => times(product, at(array, index)), at(first, index)),
    );
  }
  return sum;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';

/** How many values of `array` were written TRUE or FALSE. */
const logicals = <T>(array: ArrayArgument<T>): number => array.logical.filter(Boolean).length;

const floatSumProduct: ArrayFunction<number> = {
  arrays: (...args) =>
    sumProduct(
      args.map(arg => asArray(arg, isNumber)),
      0,
      (a, b) => a + b,
      (a, b) => a * b,
    ),
};

const proofFloat = bindFloat(proofNames, {
  functions: {
    SUMPRODUCT: floatSumProduct,
    LARGE: {
      arrays: (array, k) => {
        if (typeof k !== 'number') throw new InvalidArgumentError('k is a number');
        const sorted = asArray(array, isNumber).values.toSorted((a, b) => b - a);
        const value = sorted[k - 1];
        if (value === undefined) throw new ExcelError('#NUM!', 'k is outside the array');
        return value;
      },
    },
    HALF: x => x / 2,
    LOGICALS: { arrays: array => logicals(asArray(array, isNumber)) },
  },
  constants: { TRUE: 1, FALSE: 0 },
});

const proofDecimal = bindDecimal(proofNames, {
  functions: {
    SUMPRODUCT: {
      arrays: args =>
        sumProduct(
          args.map(arg => asArray(arg, isDecimal)),
          decimal(0),
          (a, b) => a.plus(b),
          (a, b) => a.times(b),
        ),
    },
    LOGICALS: { arrays: args => decimal(args.reduce((count, arg) => count + logicals(asArray(arg, isDecimal)), 0)) },
  },
  constants: { TRUE: decimal(1), FALSE: decimal(0) },
});

const proofRational = bindRational(proofNames, {
  functions: {
    SUMPRODUCT: {
      arrays: args =>
        sumProduct(
          args.map(arg => asArray(arg, isRational)),
          ratio(0),
          (a, b) => a.plus(b),
          (a, b) => a.times(b),
        ),
    },
    LOGICALS: { arrays: args => ratio(args.reduce((count, arg) => count + logicals(asArray(arg, isRational)), 0)) },
  },
  constants: { TRUE: ratio(1), FALSE: ratio(0) },
});

/** The values of an array node, as text: `[[1, 2], [3, 4]]` reads `1 2 ; 3 4`. */
function cells(node: Node): string {
  if (node.kind === 'call') return cells(node.args[0] ?? node);
  if (node.kind !== 'array') throw new Error(`not an array: ${node.kind}`);
  return node.rows.map(row => row.map(value => print(value)).join(' ')).join(' ; ');
}

/** The message `parse` gives for `text` in the Excel language. */
function code(text: string): string | undefined {
  const result = parse(text, { language: excel });
  return isFailure(result) && result.cause instanceof ParseError ? result.cause.message : undefined;
}

/** Turns arrays on for a two-argument function with an untyped `arrayArguments`, for the runtime check. */
function define(arrayArguments: unknown): unknown {
  // @ts-expect-error -- untyped input on purpose: the runtime check is under test.
  const language = defineLanguage({ rules: { arrayConstants: true }, functions: { f: { arity: 2, arrayArguments } } });
  return withArrayConstants(language);
}

function parseError(run: () => unknown): ParseError {
  try {
    run();
  } catch (error) {
    if (error instanceof ParseError) return error;
    throw error;
  }
  throw new Error('expected a ParseError');
}

describe('array constants: reading', () => {
  it('reads a row, a column and two rows, as Microsoft documents them', () => {
    expect(cells(parseText('{10,20,30,40}', { language: excel }).root)).toBe('10 20 30 40');
    expect(cells(parseText('{10;20;30;40}', { language: excel }).root)).toBe('10 ; 20 ; 30 ; 40');
    expect(cells(parseText('{10,20,30,40;50,60,70,80}', { language: excel }).root)).toBe(
      '10 20 30 40 ; 50 60 70 80',
    );
    const tree = parseText('SUM({1, -2.5; +3, true})', { language: excel }).root;
    expect(cells(tree)).toBe('1 -2.5 ; +3 TRUE');
    expect(tree).toMatchObject({ kind: 'call', fn: 'SUM', args: [{ kind: 'array', span: { start: 4, end: 23 } }] });
  });

  it('splits values on "." and keeps "," for decimals in a decimal-comma syntax, as Excel does there', () => {
    const read = (text: string): string => cells(parseText(text, { language: excel, syntax: decimalComma }).root);
    expect(read('SUM({1,5.2;3.4})')).toBe('1.5 2 ; 3 4');
    // Inside braces `.` never continues a dotted name: TRUE.FALSE is two values.
    expect(read('{TRUE.FALSE}')).toBe('TRUE FALSE');
    expect(read('SUM({1;2}; 3,5)')).toBe('1 ; 2');
    // A `;` argument separator with a `.` decimal: inside braces `;` still ends a row, `,` splits values.
    const semicolon = defineSyntax({ decimal: '.', separator: ';' });
    expect(cells(parseText('SUM({1,2;3,4}; 5)', { language: excel, syntax: semicolon }).root)).toBe('1 2 ; 3 4');
  });

  it('rejects what Excel rejects: nesting, formulas, names, %, parentheses, ragged rows, empty values', () => {
    expect(code('{{1}}')).toMatch(/cannot hold another array/);
    expect(code('{1+2}')).toMatch(/Expected "\}"/);
    expect(code('{x}')).toMatch(/holds numbers and constants/);
    expect(code('{SUM(1)}')).toMatch(/holds numbers and constants/);
    expect(code('{50%}')).toMatch(/Expected "\}"/);
    expect(code('{(1)}')).toMatch(/holds numbers and constants/);
    expect(code('{--1}')).toMatch(/holds numbers and constants/);
    expect(code('{1,2;3}')).toMatch(/the first row has 2, this one 1/);
    expect(code('{1;2,3}')).toMatch(/the first row has 1, this one 2/);
    expect(code('{}')).toMatch(/Missing value/);
    expect(code('{1,}')).toMatch(/Missing value/);
    expect(code('{1,2')).toMatch(/never closed/);
    expect(code('1}')).toMatch(/Unexpected "\}"/);
  });

  it('is off by default: scientific and a language without the rule read no braces', () => {
    const result = parse('{1,2}', { language: scientific });
    expect(isFailure(result) && result.cause).toMatchObject({ code: 'unexpected-token', found: '{' });
    expect(scientific.rules.arrayConstants).toBe(false);
    expect(excel.rules.arrayConstants).toBe(true);
  });

  it('never throws on hostile brace input, and what parses prints back to the same tree', async () => {
    const pieces = ['{', '}', ',', ';', '.', '1', '2.5', '-', '+', 'TRUE', 'x', 'SUM(', ')', '%', ' '];
    await fc.assert(
      fc.property(fc.array(fc.constantFrom(...pieces), { maxLength: 40 }), fc.boolean(), (parts, comma) => {
        const syntax = comma ? decimalComma : undefined;
        const result = parse(parts.join(''), { language: excel, syntax });
        if (isFailure(result)) return;
        const again = parseText(print(result, { syntax }), { language: excel, syntax });
        expect(print(again)).toBe(print(result));
      }),
    );
  });

  it('counts every value against the node budget', () => {
    const values = Array.from({ length: 30 }, (_, index) => index).join(',');
    const result = parse(`{${values}}`, { language: excel, limits: { nodes: 20 } });
    expect(result).toMatchObject({ code: 'expr.over_budget' });
  });
});

describe('array constants: print, LaTeX, names, JSON', () => {
  it('prints as Excel writes it and parses back to the same tree', () => {
    for (const text of ['SUM({1,2;3,4})', '{-1,TRUE;0.5,FALSE}', 'SUM({1e3})']) {
      const expr = parseText(text, { language: excel });
      expect(print(expr)).toBe(text);
      expect(parseText(print(expr), { language: excel }).root).toEqual(expr.root);
    }
    const comma = parseText('SUM({1,5.2;3.4}; 2,5)', { language: excel, syntax: decimalComma });
    expect(print(comma)).toBe('SUM({1.5,2;3,4}, 2.5)');
    expect(print(comma, { syntax: decimalComma })).toBe('SUM({1,5.2;3.4}; 2,5)');
    expect(print(parseText('{-1}', { language: excel }), { style: 'display' })).toBe('{−1}');
  });

  it('renders a matrix in LaTeX', () => {
    const expr = parseText('SUM({1,-2;3,TRUE})', { language: excel });
    expect(toLatex(expr, { language: excel })).toBe(
      '\\operatorname{SUM}\\left(\\begin{bmatrix}1 & -2 \\\\ 3 & \\mathit{TRUE}\\end{bmatrix}\\right)',
    );
  });

  it('names() reports the constants inside an array', () => {
    const expr = parseText('SUM({1,true}, x)', { language: excel });
    expect(names(expr, { language: excel })).toEqual({ variables: ['x'], constants: ['TRUE'], functions: ['SUM'] });
  });

  it('fromJSON round-trips version 3 and rejects arrays the language, version or rules forbid', () => {
    const expr = parseText('SUM({1,-2;3,TRUE})', { language: excel });
    // What a cache or worker hands back: the JSON text of the tree, parsed again.
    const text = JSON.stringify(expr);
    const json: unknown = JSON.parse(text);
    expect(fromJSON(json, { language: excel })).toEqual(expr);

    const span = { start: 0, end: 1 };
    const one = { kind: 'number', raw: '1', span };
    const tree = (rows: unknown, version = 3): unknown => ({
      version,
      source: 'x',
      warnings: [],
      root: { kind: 'array', rows, span },
    });
    const cause = (value: unknown, language: Language = excel): unknown => {
      const result = fromJSON(value, { language });
      return isFailure(result) ? result.cause : undefined;
    };
    expect(fromJSON(tree([[one, one]]), { language: excel })).toMatchObject({ version: 3, root: { kind: 'array' } });
    // An array is not a node of version 2, nor of a language without the rule.
    expect(cause(tree([[one]], 2))).toBeInstanceOf(ParseError);
    expect(cause(tree([[one]]), scientific)).toBeInstanceOf(ParseError);
    expect(cause(tree([]))).toBeInstanceOf(ParseError);
    expect(cause(tree([[]]))).toBeInstanceOf(ParseError);
    expect(cause(tree([[one, one], [one]]))).toBeInstanceOf(ParseError);
    expect(cause(tree([one]))).toBeInstanceOf(ParseError);
    expect(cause(tree([[{ kind: 'name', name: 'x', span }]]))).toBeInstanceOf(ParseError);
    expect(cause(tree([[{ kind: 'unary', op: '-', arg: { kind: 'name', name: 'TRUE', span }, span }]]))).toBeInstanceOf(
      ParseError,
    );
    expect(cause(tree([[{ kind: 'array', rows: [[one]], span }]]))).toBeInstanceOf(ParseError);
    // A constant in any case is stored in its registered spelling.
    expect(fromJSON(tree([[{ kind: 'name', name: 'true', span }]]), { language: excel })).toMatchObject({
      root: { rows: [[{ name: 'TRUE' }]] },
    });
  });
});

describe('array constants: compile', () => {
  it('passes each array to the function, in rows × columns of the float domain', () => {
    // Microsoft's SUMPRODUCT example with array constants: 3*2 + 4*7 + 8*6 + 6*7 + 1*5 + 9*3 = 156.
    const microsoft = 'SUMPRODUCT({3,4;8,6;1,9}, {2,7;6,7;5,3})';
    expect(evaluate(microsoft, { language: proofFloat })).toBe(156);
    // Excel skips TRUE and FALSE inside arrays: only 1*5 counts.
    expect(evaluate('sumproduct({1,TRUE,FALSE}, {5,6,7})', { language: proofFloat })).toBe(5);
    // LARGE counts them: TRUE still reads as the language's 1.
    expect(evaluate('LARGE({TRUE,0}, 1)', { language: proofFloat })).toBe(1);
    expect(evaluate('LARGE({3,-1,2}, 1) + LARGE({3;-1;2}, 3)', { language: proofFloat })).toBe(2);
    // A scalar where an array is taken arrives as a number: Excel reads it as a 1×1 array.
    const f = compile(parseText('SUMPRODUCT(x, 2) + HALF(x)', { language: proofFloat }), {
      language: proofFloat,
      variables: ['x'],
    });
    expect(f({ x: 4 })).toBe(10);
    expect(f.sample(new Float64Array([1, Number.NaN, 2]), new Float64Array(3))).toEqual(
      new Float64Array([2.5, Number.NaN, 5]),
    );
    // The function sees the shape: SUMPRODUCT of a row and a column is #VALUE!.
    const mismatch = evaluate('SUMPRODUCT({1,2}, {1;2})', { language: proofFloat });
    expect(isFailure(mismatch) && excelError(mismatch)).toBe('#VALUE!');
  });

  it('reads the values with each domain’s own number type', () => {
    expect(evaluate('SUMPRODUCT({0.1,0.2})', { language: proofFloat })).toBe(0.30000000000000004);
    const exact = compileDecimal(parseText('SUMPRODUCT({0.1,0.2}, {1,TRUE})', { language: proofDecimal }), {
      language: proofDecimal,
    });
    expect(exact.detailed()).toMatchObject({ exact: true });
    expect(exact().toString()).toBe('0.1');
    // Each domain flags TRUE and FALSE, so the proof SUMPRODUCT skips them in all three.
    const flagged = 'SUMPRODUCT({TRUE},{5}) + 10 * LOGICALS({1,true;-2,FALSE})';
    expect(evaluate(flagged, { language: proofFloat })).toBe(20);
    expect(orThrow(evaluateDecimal(flagged, { language: proofDecimal })).toString()).toBe('20');
    expect(orThrow(evaluateRational(flagged, { language: proofRational })).toString()).toBe('20');
    expect(orThrow(evaluateRational('SUMPRODUCT({0.1,-0.25}, {1,2})', { language: proofRational })).toString()).toBe(
      '-2/5',
    );
  });

  it('rejects an array anywhere but an argument that takes one: misplaced-array, #VALUE! in Excel', () => {
    for (const text of ['{1,2}', '{1,2} + 1', '-{1}', 'HALF({1})', 'LARGE(3, {1})', 'SUMPRODUCT(({1}))']) {
      const error = parseError(() => compile(parseText(text, { language: proofFloat }), { language: proofFloat }));
      expect(error.code).toBe('misplaced-array');
      expect(excelError(error)).toBe('#VALUE!');
    }
    // Decimal implements only SUMPRODUCT of the proof language, so its checks avoid HALF and LARGE.
    for (const text of ['{1,2}', '{1,2} + 1', '-{1}', 'SUMPRODUCT(({1}))']) {
      const run = (): unknown => compileDecimal(parseText(text, { language: proofDecimal }), { language: proofDecimal });
      expect(parseError(run).code).toBe('misplaced-array');
    }
    const failure = evaluate('ABS({-1})', { language: excelFloat });
    expect(isFailure(failure) && excelError(failure)).toBe('#VALUE!');
  });

  it('counts one step per array and per value', () => {
    const expr = parseText('SUMPRODUCT({1,2,3})', { language: proofFloat });
    // The call, the array and its three values.
    expect(() => compile(expr, { language: proofFloat, limits: { steps: 4 } })).toThrow(/steps/);
    expect(compile(expr, { language: proofFloat, limits: { steps: 5 } })()).toBe(6);
    // A signed value is two nodes: the sign and the number.
    const signed = parseText('SUMPRODUCT({-1})', { language: proofDecimal });
    expect(() => compileDecimal(signed, { language: proofDecimal, limits: { steps: 3 } })).toThrow(/steps/);
    expect(compileDecimal(signed, { language: proofDecimal, limits: { steps: 4 } })().toString()).toBe('-1');
  });

  it('host functions take arrays too, through options.functions', () => {
    const hostNames = withArrayConstants(
      defineLanguage({ rules: { arrayConstants: true }, functions: { count: { arity: 1, arrayArguments: [0] } } }),
    );
    const count = { arrays: (array: number | ArrayArgument<number>) => (isNumber(array) ? 1 : array.values.length) };
    expect(evaluate('count({1,2;3,4}) + count(7)', { language: hostNames, functions: { count } })).toBe(5);
    const decimalCount = {
      arrays: (array: Decimal | ArrayArgument<Decimal>) => decimal(isDecimal(array) ? 1 : array.values.length),
    };
    const counted = evaluateDecimal('count({1,2,3})', { language: hostNames, functions: { count: decimalCount } });
    expect(orThrow(counted).toString()).toBe('3');
    // Only argument 0 of pair takes an array; Decimal rejects one in the scalar position too.
    const pairNames = withArrayConstants(
      defineLanguage({ rules: { arrayConstants: true }, functions: { pair: { arity: 2, arrayArguments: [0] } } }),
    );
    const pair = { arrays: () => decimal(0) };
    const misplaced = evaluateDecimal('pair({1}, {2})', { language: pairNames, functions: { pair } });
    expect(isFailure(misplaced) && misplaced.cause).toMatchObject({ code: 'misplaced-array' });
    expect(orThrow(evaluateDecimal('pair({1}, 2)', { language: pairNames, functions: { pair } })).toString()).toBe('0');
  });

  it('an implementation that does not match its definition is a bug and throws', () => {
    const plain = bindFloat(proofNames, {
      // bindFloat accepts either shape for any name; the mismatch with the definition is caught at compile.
      functions: {
        SUMPRODUCT: (x: number) => x,
        LARGE: { arrays: () => 0 },
        HALF: { arrays: () => 0 },
        LOGICALS: { arrays: () => 0 },
      },
      constants: { TRUE: 1, FALSE: 0 },
    });
    const run = (text: string): unknown => compile(parseText(text, { language: plain }), { language: plain });
    expect(() => run('SUMPRODUCT(1)')).toThrow(InvalidArgumentError);
    expect(() => run('SUMPRODUCT(1)')).toThrow(/declares arrayArguments/);
    expect(() => run('HALF(1)')).toThrow(/declares no arrayArguments/);
  });
});

describe('array constants: definitions and types', () => {
  it('withArrayConstants checks arrayArguments against the arity, and needs the rule', () => {
    expect(() => define([2])).toThrow(InvalidArgumentError);
    expect(() => define([])).toThrow(InvalidArgumentError);
    expect(() => define([-1])).toThrow(InvalidArgumentError);
    expect(() => define({ from: 2 })).toThrow(InvalidArgumentError);
    expect(() => define('all')).toThrow(InvalidArgumentError);
    expect(proofNames.functionSpec('LARGE')?.arrayArguments).toEqual([0]);
    expect(proofNames.functionSpec('SUMPRODUCT')?.arrayArguments).toEqual({ from: 0 });
    expect(proofNames.functionSpec('HALF')?.arrayArguments).toBeUndefined();
    expect(() => withArrayConstants(defineLanguage({}))).toThrow(/arrayConstants rule/);
    // A language that extends one with arrays gets new array functions checked when a call compiles.
    const extended = defineLanguage({ extends: proofFloat, functions: { BAD: { arity: 1, arrayArguments: [3] } } });
    const run = (): unknown =>
      compile(parseText('BAD({1})', { language: extended }), {
        language: extended,
        functions: { BAD: { arrays: () => 0 } },
      });
    expect(run).toThrow(/arrayArguments must be argument positions below 1/);
  });

  it('types: the spec field, the argument, and an Excel table that needs { arrays } where the names declare it', () => {
    expectTypeOf<FunctionSpec['arrayArguments']>().toEqualTypeOf<
      readonly number[] | { readonly from: number } | undefined
    >();
    expectTypeOf<ArrayArgument<Decimal>['values']>().toEqualTypeOf<readonly Decimal[]>();
    expectTypeOf<ArrayArgument<Rational>['logical']>().toEqualTypeOf<readonly boolean[]>();
    expectTypeOf<ArrayNode['rows'][number][number]['kind']>().toEqualTypeOf<'number' | 'name' | 'unary'>();
    type TableNames = {
      readonly TOTAL: { readonly arity: 1; readonly arrayArguments: readonly [0] };
      readonly TWICE: { readonly arity: 1 };
    };
    expectTypeOf<FloatTable<TableNames>['TOTAL']>().toEqualTypeOf<ArrayFunction<number>>();
    expectTypeOf<FloatTable<TableNames>['TWICE']>().toEqualTypeOf<(...args: number[]) => number>();
    expectTypeOf<ArrayFunction<Rational>['arrays']>().parameters.toEqualTypeOf<(Rational | ArrayArgument<Rational>)[]>();
  });
});
