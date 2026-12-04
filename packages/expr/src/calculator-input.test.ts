/**
 * Calculator-style input: the `times: 'x'` and `divide: ':'` marks on `Syntax`,
 * and the spreadsheet percent `n%` (n / 100) in every domain. A shopper types
 * `19.99x3` or `200*20%`; the stored form stays canonical (`*`, `/`, `%`).
 */
import { describe, expect, expectTypeOf, it } from 'vitest';

import { isFailure, orThrow } from '@arki/failure';

import type { Node, PercentNode } from './index.js';
import type { Syntax } from './syntax.js';
import { children } from './ast.js';
import { evaluate as complexEvaluate } from './complex.js';
import { evaluate as decimalEvaluate } from './decimal.js';
import { InvalidExpression, InvalidSyntax, ParseError } from './errors.js';
import { evaluate as floatEvaluate } from './float.js';
import { fromJSON } from './json.js';
import { defineLanguage, scientific } from './language.js';
import { toLatex } from './latex.js';
import { names } from './names.js';
import { parse, parseText } from './parser.js';
import { print } from './print.js';
import { evaluate as rationalEvaluate } from './rational.js';
import type { StandardSchemaV1 } from '@arki/schema';
import { canonical, decimalComma, defineSyntax, parseSyntax, syntaxSchema } from './syntax.js';

const calculator = defineSyntax({ decimal: '.', separator: ',', times: 'x', divide: ':' });

function float(text: string, syntax?: Syntax): number {
  return orThrow(floatEvaluate(text, { syntax }));
}

/** What a cache or worker hands back: the JSON text of a tree, parsed again. */
function viaJSON(value: unknown): unknown {
  const text = JSON.stringify(value);
  return JSON.parse(text);
}

function failure(text: string, syntax?: Syntax): ParseError {
  const result = parse(text, { syntax });
  if (!InvalidExpression.is(result)) throw new Error(`expected "${text}" to be rejected`);
  if (!(result.cause instanceof ParseError)) throw new Error('expected a ParseError cause');
  return result.cause;
}

describe('times: "x" reads a typed x as multiplication', () => {
  it.each([
    ['19.99x3', 59.97],
    ['2x(3+1)', 8],
    ['2xsqrt(9)', 6],
    ['exp(0)x2', 2],
    ['2X3', 6],
    ['2 x 3', 6],
  ])('%s = %d', (text, expected) => {
    expect(float(text, calculator)).toBeCloseTo(expected, 12);
  });

  it('keeps an x inside a word, so exp, max and fix still name their functions', () => {
    expect(print(parseText('exp(1)xfix(2.5)', { syntax: calculator }))).toBe('exp(1) * fix(2.5)');
    // max is a host function here; the scientific language has none.
    const withMax = defineLanguage({ extends: scientific, functions: { max: { arity: [1, 16] } } });
    const result = floatEvaluate('max(1,2)x3', { syntax: calculator, language: withMax, functions: { max: Math.max } });
    expect(orThrow(result)).toBe(6);
  });

  it('stores the canonical *, so the stored text needs no syntax to read back', () => {
    const stored = print(parseText('19.99x3', { syntax: calculator }));
    expect(stored).toBe('19.99 * 3');
    expect(float(stored)).toBeCloseTo(59.97, 12);
  });

  it('without the mark, x is a name exactly as before', () => {
    expect(print(parseText('2x'))).toBe('2 * x');
    expect(print(parseText('2x3'))).toBe('2 * x3');
    expect(print(parseText('2x', { syntax: canonical }))).toBe('2 * x');
  });

  it('with the mark, x is never a variable: a lone x is an operator without operands', () => {
    expect(failure('x', calculator).code).toBe('unexpected-token');
  });

  it('works with the decimal comma too', () => {
    const comma = defineSyntax({ decimal: ',', separator: ';', times: 'x' });
    expect(orThrow(decimalEvaluate('19,99x3', { syntax: comma })).toString()).toBe('59.97');
  });
});

describe('divide: ":" reads a typed colon as division', () => {
  it('10:4 = 2.5, and the stored text writes /', () => {
    expect(float('10:4', calculator)).toBe(2.5);
    expect(print(parseText('10:4', { syntax: calculator }))).toBe('10 / 4');
  });

  it('without the mark, : is still an unexpected character', () => {
    expect(failure('10:4').code).toBe('unexpected-token');
  });
});

describe('error spans point into the text the caller typed', () => {
  it('a bad token after an x mark keeps its offset', () => {
    // `2x)`: the ")" at offset 2 has no "(".
    expect(failure('2x)', calculator).span).toEqual({ start: 2, end: 3 });
    // `3:x`: x is the operator at offset 2, which cannot start an operand.
    expect(failure('3:x', calculator).span).toEqual({ start: 2, end: 3 });
  });

  it('node spans cover the typed marks', () => {
    const expr = parseText('19.99x3', { syntax: calculator });
    expect(expr.root.span).toEqual({ start: 0, end: 7 });
  });
});

describe('parseSyntax and defineSyntax accept the marks', () => {
  it('reads stored marks and keeps an absent mark absent', () => {
    expect(parseSyntax({ decimal: '.', separator: ',', times: 'x', divide: ':' })).toEqual(calculator);
    expect(parseSyntax({ decimal: ',', separator: ';', divide: ':' })).toEqual({
      decimal: ',',
      separator: ';',
      divide: ':',
    });
    expect(parseSyntax({ decimal: '.', separator: ',' })).toEqual(canonical);
    expect(Object.isFrozen(calculator)).toBe(true);
  });

  it('rejects any other mark, because a stored setting comes from outside', () => {
    for (const stored of [
      { decimal: '.', separator: ',', times: '*' },
      { decimal: '.', separator: ',', times: 'X' },
      { decimal: '.', separator: ',', divide: '/' },
      { decimal: '.', separator: ',', divide: '÷' },
    ]) {
      expect(InvalidSyntax.is(parseSyntax(stored)), JSON.stringify(stored)).toBe(true);
    }
  });

  it('checks through one Standard Schema, whose output is exactly Syntax (A-39)', () => {
    expectTypeOf<StandardSchemaV1.InferOutput<typeof syntaxSchema>>().toEqualTypeOf<Syntax>();
    expectTypeOf<Syntax>().toEqualTypeOf<StandardSchemaV1.InferOutput<typeof syntaxSchema>>();
    expect(syntaxSchema['~standard'].validate({ decimal: ',', separator: ',' })).toMatchObject({ issues: [{}] });
    expect(syntaxSchema['~standard'].validate({ decimal: ',', separator: ';', times: 'x' })).toEqual({
      value: { decimal: ',', separator: ';', times: 'x' },
    });
    for (const stored of [null, 'canonical', [], { decimal: '.', separator: ':' }, { separator: ',' }]) {
      expect(InvalidSyntax.is(parseSyntax(stored)), JSON.stringify(stored)).toBe(true);
    }
  });

  it('leaves the presets as they were', () => {
    expect(canonical).toEqual({ decimal: '.', separator: ',' });
    expect(decimalComma).toEqual({ decimal: ',', separator: ';' });
  });

  it('types the marks as optional literals', () => {
    expectTypeOf<Syntax['times']>().toEqualTypeOf<'x' | undefined>();
    expectTypeOf<Syntax['divide']>().toEqualTypeOf<':' | undefined>();
    expectTypeOf<Parameters<typeof defineSyntax>[0]['times']>().toEqualTypeOf<'x' | undefined>();
    expectTypeOf(defineSyntax).returns.toEqualTypeOf<Syntax>();
  });
});

describe('n% is n / 100, the spreadsheet rule, in every domain', () => {
  it.each([
    ['20%', 0.2],
    ['200*20%', 40],
    ['200-20%', 199.8],
    ['50%*50%', 0.25],
  ])('float: %s = %d', (text, expected) => {
    expect(float(text)).toBeCloseTo(expected, 12);
  });

  it.each([
    ['20%', '0.2'],
    ['200*20%', '40.0'],
    ['200-20%', '199.8'],
    ['50%*50%', '0.25'],
  ])('decimal: %s = %s, exact', (text, expected) => {
    expect(orThrow(decimalEvaluate(text)).toString()).toBe(expected);
  });

  it('rational and complex agree', () => {
    expect(orThrow(rationalEvaluate('200-20%')).toString()).toBe('999/5');
    expect(orThrow(rationalEvaluate('(1/3)%')).toString()).toBe('1/300');
    expect(orThrow(complexEvaluate('(2+4i)%')).toString()).toBe(orThrow(complexEvaluate('(2+4i)/100')).toString());
  });

  it('works with the x and : marks: 19.99x20% and 50%:2', () => {
    expect(float('19.99x20%', calculator)).toBeCloseTo(3.998, 12);
    expect(float('50%:2', calculator)).toBe(0.25);
  });
});

describe('% binds like a spreadsheet percent: tighter than ^, beside !', () => {
  it('10^200% is 10^2, and 10%^2 is (10%)^2', () => {
    expect(float('10^200%')).toBe(100);
    expect(float('10%^2')).toBeCloseTo(0.01, 15);
  });

  it('applies before unary minus and after a group', () => {
    expect(float('-20%')).toBe(-0.2);
    expect(float('(100+50)%')).toBe(1.5);
    expect(float('2(50)%')).toBe(1);
  });

  it('5!% is (5!)%, %% divides twice, and 20%! is the factorial of 0.2', () => {
    expect(float('5!%')).toBe(1.2);
    expect(float('20%%')).toBeCloseTo(0.002, 15);
    expect(print(parseText('20%!'))).toBe('20%!');
    const factorialOfFraction = decimalEvaluate('20%!');
    expect(isFailure(factorialOfFraction)).toBe(true);
  });

  it('a number after % is an error, never a modulo', () => {
    expect(failure('20%3').code).toBe('unexpected-token');
    expect(failure('%').code).toBe('unexpected-token');
  });
});

describe('the percent node', () => {
  it('prints, round-trips and shows as LaTeX', () => {
    const expr = parseText('200 - 20%x');
    expect(print(expr)).toBe('200 - 20% * x');
    expect(print(expr, { style: 'display' })).toBe('200 − 20%x');
    expect(parseText(print(expr)).root).toMatchObject({ right: { left: { kind: 'percent' } } });
    expect(toLatex(parseText('200*20%'))).toBe(String.raw`200 \cdot 20\%`);
    expect(toLatex(parseText('(a+b)%'))).toBe(String.raw`\left(a + b\right)\%`);
  });

  it('adds parentheses for a hand-built sum under %', () => {
    const sum: Node = {
      kind: 'binary',
      op: '+',
      left: { kind: 'name', name: 'a', span: { start: 0, end: 0 } },
      right: { kind: 'name', name: 'b', span: { start: 0, end: 0 } },
      implicit: false,
      span: { start: 0, end: 0 },
    };
    expect(print({ kind: 'percent', arg: sum, span: sum.span })).toBe('(a + b)%');
  });

  it('round-trips through JSON and is checked like any node', () => {
    const expr = parseText('rate% * base');
    expect(fromJSON(viaJSON(expr))).toEqual(expr);
    const extra = { ...expr, root: { ...expr.root, left: { kind: 'percent', arg: 1, span: { start: 0, end: 5 } } } };
    expect(InvalidExpression.is(fromJSON(viaJSON(extra)))).toBe(true);
  });

  it('is visited by children and names', () => {
    const expr = parseText('rate%');
    expect(children(expr.root)).toEqual([{ kind: 'name', name: 'rate', span: { start: 0, end: 4 } }]);
    expect(names(expr).variables).toEqual(['rate']);
  });

  it('counts toward the node budget', () => {
    expect(isFailure(parse('1%%%', { limits: { nodes: 3 } }))).toBe(true);
    expect(isFailure(parse('1%%', { limits: { nodes: 3 } }))).toBe(false);
  });
});

describe('the public types', () => {
  it('exports PercentNode as a member of Node', () => {
    expectTypeOf<Extract<Node, { kind: 'percent' }>>().toEqualTypeOf<PercentNode>();
  });
});
