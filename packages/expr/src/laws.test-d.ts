/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, no numeric code in the root entry: an import graph, held by the bundle size checks;
 * - law 2, no `eval`, no `new Function`, no regular expressions in the lexer: held by review and lint;
 * - law 3, beyond the returned failure: that a budget check runs before the costly work is a runtime order;
 * - law 4, beyond the returned failure: the field-by-field checks of a stored tree run at runtime;
 * - law 5, errors, not `NaN`: every domain value is a `number` or a math value, so `NaN` fits the type;
 * - law 6, Decimal rounds `'unnecessary'` by default: a default value, held by the runtime tests;
 * - law 7, no fallback to float: `not-in-domain` is found by `compile` at runtime;
 * - law 8, canonical text is the storage form: a storage choice of the app;
 * - law 9, beyond the code lists: a stable code cannot be proven stable by a type;
 * - law 10, beyond scopes: a type written twice still compiles, so review holds the rest;
 * - law 11 and law 14, Excel tables and array code stay in their entries: an import graph;
 * - law 12, Excel's documented results: held by the reference tests;
 * - law 13, `extraCost(args)`: an optional field, so a function without it still compiles;
 * - law 15, TRUE and FALSE read from `ArrayArgument.logical`: a runtime reading of the values.
 */
import { describe, it } from 'vitest';

import { isFailure, orThrow } from '@arki/failure';

import { compile } from './decimal.js';
import { EXPR_ERROR_CODES, ExprTypeError, fromJSON, parse, ParseError, print } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const stored: unknown;

describe('the laws the compiler holds', () => {
  it('law 3: parse returns its failure, so the result is not a tree until it is checked', () => {
    const parsed = parse('base * (1 + rate)');
    // @ts-expect-error -- `parse` may return `ExpressionOverBudget` or `InvalidExpression`, not a tree
    compile(parsed);
    if (isFailure(parsed)) return;
    compile(parsed);
    compile(orThrow(parse('1 + 2')));
  });

  it('law 4: fromJSON returns its failure, so a stored tree is not a tree until it is checked', () => {
    const tree = fromJSON(stored);
    // @ts-expect-error -- `fromJSON` may return `InvalidExpression` for a bad tree, which has no text
    print(tree);
    if (isFailure(tree)) return;
    print(tree);
  });

  it('law 9: an error code is one of the listed codes', () => {
    const span = { start: 0, end: 1 };
    new ParseError('wrong number of arguments', { code: 'arity', span, found: 'f' });
    // @ts-expect-error -- `typo` is not a `ParseErrorCode`
    new ParseError('wrong number of arguments', { code: 'typo', span, found: 'f' });
    new ExprTypeError(EXPR_ERROR_CODES.notText, 'parse expects a string', 'Pass a string.');
    // @ts-expect-error -- a thrown code comes from `EXPR_ERROR_CODES`, not a free string
    new ExprTypeError('ARKI_EXPR_E999', 'parse expects a string', 'Pass a string.');
  });

  it('law 10: a compiled function takes the scope its `variables` name, with no type argument', () => {
    const total = compile(orThrow(parse('base * (1 + rate)')), { variables: ['base', 'rate'] });
    total({ base: '19.99', rate: '0.19' });
    // @ts-expect-error -- `rate` is named in `variables`, so the scope must hold it
    total({ base: '19.99' });
    // @ts-expect-error -- `tax` is not named in `variables`
    total({ base: '19.99', rate: '0.19', tax: '1' });
  });
});
