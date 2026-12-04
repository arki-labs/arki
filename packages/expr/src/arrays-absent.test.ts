/**
 * Without the excel language the array support is never loaded (this file
 * imports no Excel module, and vitest gives each file its own modules). A
 * language that sets `arrayConstants` by itself cannot read arrays: that is
 * misuse and throws; `scientific` and stored trees behave as before.
 */
import { isFailure } from '@arki/failure';
import { InvalidArgumentError } from '@arki/math/errors';
import { describe, expect, it } from 'vitest';

import { fromJSON } from './json.js';
import { defineLanguage, scientific } from './language.js';
import { parse } from './parser.js';

describe('array constants without the excel language', () => {
  it('a language that only sets the rule throws when it parses: the support comes with @arki/expr/excel', () => {
    const own = defineLanguage({ rules: { arrayConstants: true } });
    expect(() => parse('{1,2}', { language: own })).toThrow(InvalidArgumentError);
    expect(() => parse('1 + 2', { language: own })).toThrow(/need the excel language/);
  });

  it('scientific reads no braces, and a stored array is a failure, never a throw', () => {
    const result = parse('{1}', { language: scientific });
    expect(isFailure(result) && result.cause).toMatchObject({ code: 'unexpected-token', found: '{' });
    const span = { start: 0, end: 1 };
    const stored = {
      version: 3,
      source: 'x',
      warnings: [],
      root: { kind: 'array', rows: [[{ kind: 'number', raw: '1', span }]], span },
    };
    expect(fromJSON(stored)).toMatchObject({ code: 'expr.invalid_text' });
  });
});
