/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, the root entry loads no Docker client and no MSW: an import graph, checked by `src/root-entry-light.test.ts`;
 * - law 2, how `exports` are distributed: package.json, not code;
 * - law 3, optional peers stay optional: which file imports what, not a type;
 * - law 4, the message names the field, the expected and the actual value: text, checked by the assertion tests;
 * - law 5, that a scorer throws `UnscorableError` and `.not` keeps it: runtime control flow, checked by `src/ai/ai.test.ts`;
 * - law 6, no `any`, `@ts-ignore` or unsafe cast: a source scan in `src/no-any.test.ts` and lint;
 * - law 7, no hand-written guard inside this package: code review; only the public side is typed;
 * - law 8, a primitive lands after its second use: a review rule;
 * - law 9, every container carries the run label: runtime, checked by the service contract in `src/stack/contract.ts`;
 * - law 10, mock with MSW, not a stubbed `fetch`: a review rule;
 * - law 11, log through `getLogger`: lint and review.
 */
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import type { Failure } from '@arki/failure';

import type { Score } from './ai/index.js';
import { assertArrayLength, assertMatchesSchema, assertPaginationValid, assertTimestamps } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const score: Score;

/** A hand-written guard: what law 7 forbids. */
const isText = (input: unknown): input is string => typeof input === 'string';

describe('the laws the compiler holds', () => {
  it('law 4: an assertion returns nothing, so no caller can take its result for a failure value', () => {
    const done: void = assertArrayLength([], 0);
    // @ts-expect-error -- an assertion returns void, never a failure value
    const failed: Failure = assertArrayLength([], 0);
    expectTypeOf(assertTimestamps).returns.toEqualTypeOf<void>();
    expectTypeOf(done).toBeVoid();
    expectTypeOf(failed).toEqualTypeOf<Failure>();
  });

  it('law 5: an unscorable score has no pass to read, and cannot carry one', () => {
    if (score.status === 'scored') expectTypeOf(score.pass).toEqualTypeOf<boolean>();
    // @ts-expect-error -- `pass` exists only once the score is narrowed to `scored`
    void score.pass;
    const cannot: Score = { name: 'never', reason: 'no judge', status: 'unscorable' };
    // @ts-expect-error -- an unscorable score cannot say it passed
    const passing: Score = { name: 'never', reason: 'no judge', status: 'unscorable', pass: true };
    void cannot;
    void passing;
  });

  it('law 7: the assertions validate with a Standard Schema, never a hand-written guard', () => {
    const value: unknown = 'x';
    assertMatchesSchema(value, z.string());
    expectTypeOf(value).toEqualTypeOf<string>();
    // @ts-expect-error -- a type guard is not a Standard Schema
    assertMatchesSchema('x', isText);
    assertPaginationValid({ items: [] }, { itemSchema: z.string() });
    // @ts-expect-error -- `itemSchema` takes a Standard Schema, not a guard
    assertPaginationValid({ items: [] }, { itemSchema: isText });
  });
});
