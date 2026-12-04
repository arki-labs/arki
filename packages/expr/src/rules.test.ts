/**
 * Language rules: how a language reads names and operators. `scientific` uses
 * every default; the spreadsheet rules exist for `@arki/expr/excel`, and each
 * one is proven here on a small language of its own, so a change to the Excel
 * tables cannot hide a broken rule.
 */
import { isFailure } from '@arki/failure';
import { InvalidArgumentError } from '@arki/math/errors';
import { describe, expect, it } from 'vitest';

import { compile, evaluate } from './float.js';
import { fromJSON } from './json.js';
import { defineLanguage, scientific } from './language.js';
import { names } from './names.js';
import { parse, parseText } from './parser.js';
import { print } from './print.js';

const sheet = defineLanguage({
  rules: { case: 'insensitive', dottedNames: true },
  functions: {
    SUM: { arity: [1, 255] },
    'T.INV.2T': { arity: 2 },
    'NORM.S.DIST': { arity: 2 },
    RATE: { arity: 1 },
  },
  constants: { TRUE: {} },
});

/** What a cache hands back: the JSON text of a tree, parsed again. */
function viaJSON(value: unknown): unknown {
  const text = JSON.stringify(value);
  return JSON.parse(text);
}

function args(count: number): string {
  return Array.from({ length: count }, () => '1').join(', ');
}

const sum = (...values: number[]): number => values.reduce((total, value) => total + value, 0);
const sheetFunctions = {
  SUM: sum,
  'T.INV.2T': (a: number, b: number) => a + b,
  'NORM.S.DIST': Math.min,
  RATE: (r: number) => r * 2,
};

describe("case: 'insensitive'", () => {
  it('reads any case and stores the registered spelling, so the stored text is one form', () => {
    // Why: a spreadsheet user types `sum(1)`; the saved formula must read back as `SUM(1)` everywhere.
    expect(print(parseText('sum(1, 2) + Sum(3) + true', { language: sheet }))).toBe('SUM(1, 2) + SUM(3) + TRUE');
    expect(
      names(parseText('sUm(x) + True', { language: sheet }), {
        language: sheet,
      }),
    ).toEqual({
      variables: ['x'],
      constants: ['TRUE'],
      functions: ['SUM'],
    });
  });

  it('folds ASCII letters only, so the locale never changes a name', () => {
    const greek = defineLanguage({
      rules: { case: 'insensitive' },
      constants: { α: {} },
    });
    expect(greek.constantSpec('α')?.name).toBe('α');
    // Α (capital alpha) is another letter, not α in another case.
    expect(greek.constantSpec('Α')).toBeUndefined();
  });

  it('keeps variables case-sensitive: the host declares them', () => {
    const f = compile(parseText('Total * 2 + total', { language: sheet }), {
      language: sheet,
      variables: ['Total', 'total'],
      functions: sheetFunctions,
      constants: { TRUE: 1 },
    });
    expect(f({ Total: 1, total: 10 })).toBe(12);
  });

  it('rejects two names that fold to one', () => {
    expect(() =>
      defineLanguage({
        rules: { case: 'insensitive' },
        functions: { sum: { arity: 1 }, SUM: { arity: 1 } },
      }),
    ).toThrow(/conflict/);
    expect(() =>
      defineLanguage({
        rules: { case: 'insensitive' },
        functions: { pi: { arity: 1 } },
        constants: { PI: {} },
      }),
    ).toThrow(/conflict/);
  });

  it('fromJSON accepts any case and stores the registered spelling', () => {
    const lower = JSON.parse(
      JSON.stringify(parseText('sum(1) + true', { language: sheet }))
        .replace('"SUM"', '"sum"')
        .replace('"TRUE"', '"true"'),
    );
    const restored = fromJSON(lower, { language: sheet });
    expect(isFailure(restored) ? restored : print(restored)).toBe('SUM(1) + TRUE');
  });

  it('leaves scientific case-sensitive: SIN is not sin', () => {
    expect(parse('SIN(1)')).toMatchObject({
      code: 'expr.invalid_text',
      cause: { code: 'not-a-function' },
    });
  });
});

describe('dottedNames', () => {
  it('reads a dot between letters or digits as part of the name', () => {
    expect(
      print(
        parseText('t.inv.2t(0.05, 10) + norm.s.dist(1, 2)', {
          language: sheet,
        }),
      ),
    ).toBe('T.INV.2T(0.05, 10) + NORM.S.DIST(1, 2)');
  });

  it('never starts, ends or doubles a dot in a registered name', () => {
    for (const name of ['.A', 'A.', 'A..B', '1.A']) {
      expect(
        () =>
          defineLanguage({
            rules: { dottedNames: true },
            functions: { [name]: { arity: 1 } },
          }),
        name,
      ).toThrow(InvalidArgumentError);
    }
    // Without the rule a dot is no part of a name, as before.
    expect(() => defineLanguage({ functions: { 'A.B': { arity: 1 } } })).toThrow(InvalidArgumentError);
  });

  it('keeps decimals: a dot after a digit still starts the fraction, and x.5 is one name', () => {
    expect(print(parseText('1.5 + .5', { language: sheet }))).toBe('1.5 + .5');
    expect(names(parseText('x.5', { language: sheet })).variables).toEqual(['x.5']);
    // scientific still rejects the dot after a name.
    expect(parse('x.5')).toMatchObject({ code: 'expr.invalid_text' });
  });
});

describe("power: 'left' and negation: 'before-power'", () => {
  const spreadsheet = defineLanguage({
    extends: scientific,
    rules: { power: 'left', negation: 'before-power' },
  });
  const value = (text: string): unknown => evaluate(text, { language: spreadsheet });

  it('reads -2^2 as (-2)^2 and 2^3^2 as (2^3)^2, as a spreadsheet does', () => {
    expect(value('-2^2')).toBe(4);
    expect(value('2^3^2')).toBe(64);
    expect(value('2^-1')).toBe(0.5);
    expect(value('2*-3^2')).toBe(18);
    expect(value('-2^2^3')).toBe(64);
    expect(value('2*3^2')).toBe(18);
  });

  it('leaves scientific unchanged: -2^2 is -4 and 2^3^2 is 512', () => {
    expect(evaluate('-2^2')).toBe(-4);
    expect(evaluate('2^3^2')).toBe(512);
  });

  it('prints a tree that reads back the same way in its own language', () => {
    for (const text of ['-2^2', '2^3^2', '2^(3^2)', '-(2^2)', '2^-1^2']) {
      const printed = print(parseText(text, { language: spreadsheet }));
      expect(value(printed), `${text} printed as ${printed}`).toBe(value(text));
    }
  });

  it('each rule works alone', () => {
    const leftOnly = defineLanguage({
      extends: scientific,
      rules: { power: 'left' },
    });
    expect(evaluate('2^3^2', { language: leftOnly })).toBe(64);
    expect(evaluate('-2^2', { language: leftOnly })).toBe(-4);
    const signOnly = defineLanguage({
      extends: scientific,
      rules: { negation: 'before-power' },
    });
    expect(evaluate('2^3^2', { language: signOnly })).toBe(512);
    expect(evaluate('-2^2', { language: signOnly })).toBe(4);
  });

  it('rejects a rule value it does not know', () => {
    expect(() => defineLanguage({ rules: JSON.parse('{"power":"up"}') })).toThrow(InvalidArgumentError);
  });
});

describe('variablesShadowFunctions', () => {
  const shadowing = defineLanguage({
    extends: sheet,
    rules: { variablesShadowFunctions: true },
  });

  it('reads a function name without ( as a variable the host declared', () => {
    // Why: Excel formulas name inputs after functions (`rate`, `pv`); the name means the input unless called.
    const f = compile(parseText('RATE(rate) + rate', { language: shadowing }), {
      language: shadowing,
      variables: ['rate'],
      functions: sheetFunctions,
      constants: { TRUE: 1 },
    });
    expect(f({ rate: 3 })).toBe(9);
  });

  it('still rejects an undeclared one, and the rule is off by default', () => {
    expect(() =>
      compile(parseText('RATE + 1', { language: shadowing }), {
        language: shadowing,
        functions: sheetFunctions,
        constants: { TRUE: 1 },
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown-name' }));
    expect(parse('RATE + 1', { language: sheet })).toMatchObject({
      cause: { code: 'unexpected-token' },
    });
    expect(() =>
      compile(parseText('1', { language: sheet }), {
        language: sheet,
        variables: ['rate'],
        functions: sheetFunctions,
        constants: { TRUE: 1 },
      }),
    ).toThrow(expect.objectContaining({ code: 'name-conflict' }));
  });

  it('fromJSON accepts the name node it allows', () => {
    const tree = parseText('rate', { language: shadowing });
    expect(fromJSON(viaJSON(tree), { language: shadowing })).toEqual(tree);
    expect(fromJSON(viaJSON(tree), { language: sheet })).toMatchObject({
      code: 'expr.invalid_text',
    });
  });
});

describe('arguments', () => {
  it('takes up to 255 arguments, as Excel does, and counts the 256th as an arity error', () => {
    expect(
      evaluate(`SUM(${args(255)})`, {
        language: sheet,
        functions: sheetFunctions,
        constants: { TRUE: 1 },
      }),
    ).toBe(255);
    expect(parse(`SUM(${args(256)})`, { language: sheet })).toMatchObject({
      cause: { code: 'arity' },
    });
  });

  it('rejects an empty argument with a hint, instead of guessing a default', () => {
    expect(parse('SUM(1,)', { language: sheet })).toMatchObject({
      cause: { code: 'unexpected-token' },
    });
    for (const text of ['SUM(1,,2)', 'SUM(,1)']) {
      expect(parse(text, { language: sheet }), text).toMatchObject({
        cause: {
          code: 'unexpected-token',
          message: expect.stringContaining('such as 0'),
        },
      });
    }
  });
});

describe('built-ins answer only to names the language registers', () => {
  it('reads e as a variable in a language without the constant e', () => {
    // Why: in a spreadsheet `e` is a plain name; Euler's number must not leak in from the float built-ins.
    const bare = defineLanguage({ functions: { f: { arity: 1 } } });
    expect(
      compile(parseText('e + 1', { language: bare }), {
        language: bare,
        variables: ['e'],
        functions: { f: Math.abs },
      })({ e: 2 }),
    ).toBe(3);
    expect(
      compile(parseText('sin + 1', { language: bare }), {
        language: bare,
        variables: ['sin'],
        functions: { f: Math.abs },
      })({ sin: 2 }),
    ).toBe(3);
  });

  it('lets a host constant named e keep its own value where the language has no e', () => {
    const bare = defineLanguage({ functions: { f: { arity: 1 } } });
    expect(evaluate('e * 2', { language: bare, functions: { f: Math.abs }, constants: { e: 5 } })).toBe(10);
  });

  it('keeps scientific constants and functions as before', () => {
    expect(evaluate('e^0 + sin(0) + pi*0')).toBe(1);
  });
});
