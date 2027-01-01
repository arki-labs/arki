/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, a failure is returned, never thrown: TypeScript does not type what a function throws;
 * - law 3, write each type once: a hand-written union or return type still compiles when it is right;
 * - law 4, one `defineFailure` per kind: two definitions of one kind both compile;
 * - law 5, in part: two definitions with one code both compile. A plain `string` code compiles too,
 *   and the runtime check refuses it when it is `''` or `ok`;
 * - law 6, no `@arki/schema` import: an import graph is not in the types;
 * - law 8, a discarded failure: held by lint (`failure/must-use`);
 * - law 9, `accept` after a bare `isFailure`: held by lint (`failure/no-blind-accept`);
 * - law 10, `FailureError` is not handled: a thrown error is not in the types;
 * - law 11, JSDoc on every error code: held by `arki-library-check`;
 * - law 12, no runtime dependencies and browser-safe entries: an import graph;
 * - law 13, lossless JSON wire data: a schema's output type does not say it survives JSON, the runtime checks it;
 * - law 14, precise failures and private causes: a runtime behaviour;
 * - law 15, no value in a message: a message is a `string`, and a `string` can hold a value.
 */
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import { defineFailure, invariant, isFailure, match, unreachable } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
type Post = { readonly id: string; readonly title: string };
const PostNotFound = defineFailure('post.not_found', { status: 404, data: z.object({ id: z.string() }) });
declare const found: Post | ReturnType<typeof PostNotFound>;
declare const fallback: Post;
declare const fromConfig: string;
type Kind = 'draft' | 'live';

// Law 15 (checked in its test below): a missed case does not reach `unreachable`, and `invariant` narrows.

const exhaust = (kind: Kind): number => {
  switch (kind) {
    case 'draft': {
      return 1;
    }
    case 'live': {
      return 2;
    }
    default: {
      return unreachable(kind);
    }
  }
};
const forgot = (kind: Kind): number => {
  if (kind === 'draft') return 1;
  // @ts-expect-error -- 'live' is not handled, so `kind` is not `never`
  return unreachable(kind);
};
const read = (value: string | undefined): string => {
  invariant(value !== undefined);
  return value;
};
const unread = (value: string | undefined): string => {
  // @ts-expect-error -- without `invariant`, `value` may still be `undefined`
  return value;
};

describe('the laws the compiler holds', () => {
  it('law 2: success is the value itself, with no `.value` step', () => {
    if (isFailure(found)) return;
    const title: string = found.title;
    // @ts-expect-error -- a success is the value itself: there is no `.value` to unwrap
    const wrapped: string = found.value.title;
    void [title, wrapped];
  });

  it('law 5: a code is dotted, so `ok`, `""` and a code with no dot do not compile', () => {
    const NotFound = defineFailure('post.not_found', { status: 404 });
    expectTypeOf(NotFound.code).toEqualTypeOf<'post.not_found'>();
    // @ts-expect-error -- `ok` is reserved for the success branch of `match`
    defineFailure('ok');
    // @ts-expect-error -- an empty code has no dot
    defineFailure('');
    // @ts-expect-error -- a code is `<package>.<snake_case>`, with a dot
    defineFailure('nodot', { status: 409 });
    // A plain `string` and a generic wrapper still compile; the runtime check guards them.
    expectTypeOf(defineFailure(fromConfig).code).toEqualTypeOf<string>();
    const define = <C extends string>(code: C) => defineFailure(code, { status: 409 });
    // A generic prefix compiles too (a wrapper that builds `<package>.<name>`).
    const definePrefixed = <Name extends string>(name: Name) => defineFailure(`post.${name}`, { status: 409 });
    void definePrefixed;
    expectTypeOf(define('post.locked').code).toEqualTypeOf<'post.locked'>();
  });

  it('law 6: failure data is a Standard Schema', () => {
    defineFailure('post.locked', { data: z.object({ id: z.string() }) });
    // @ts-expect-error -- a plain object is not a Standard Schema
    defineFailure('post.locked_plain', { data: { id: 'string' } });
  });

  it('law 7: check before use, never truthiness or `??`', () => {
    // @ts-expect-error -- a failure is a truthy object, so `??` does not drop it
    const coalesced: Post = found ?? fallback; // eslint-disable-line @typescript-eslint/no-unnecessary-condition -- the broken form under test
    // @ts-expect-error -- a failure is truthy, so `&&` keeps it
    const truthy: string = found && found.title; // eslint-disable-line @typescript-eslint/no-unnecessary-condition -- the broken form under test
    const checked: Post = isFailure(found) ? fallback : found;
    const byKind: Post = PostNotFound.is(found) ? fallback : found;
    void [coalesced, truthy, checked, byKind];
  });

  it('law 10: match on the code, never on the message', () => {
    match(found, { ok: post => post.title, 'post.not_found': failure => failure.data.id });
    // @ts-expect-error -- 'post.notfound' is not a code the value can carry
    match(found, { ok: post => post.title, 'post.notfound': () => 'missing' });
    // @ts-expect-error -- every code needs its handler: a message test cannot stand in for it
    match(found, { ok: post => post.title });
  });

  it('law 15: `unreachable` takes only `never`, and `invariant` narrows', () => {
    // The checks are the functions `exhaust`, `forgot`, `read` and `unread` at the top of this file.
    void [exhaust, forgot, read, unread];
  });
});
