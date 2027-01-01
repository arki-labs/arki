/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, a browser-safe main entry: an import graph, held by the runtime checks;
 * - law 2, Drizzle and oRPC code each in one file: an import graph;
 * - law 3, beyond the check before use: JSDoc, `@fix`, `@verify` and remediation are held by `arki-library-check`;
 * - law 5, Web Crypto only: a `Math.random` fallback still compiles, held by review and the provider tests;
 * - law 6, no `TextDecoder`: it is in the lib this package compiles with, held by the Hermes runtime check;
 * - law 8, no deleted public export: a review rule;
 * - law 9, breaking changes as a minor changeset: a release rule.
 */
import { oc } from '@orpc/contract';
import { describe, it } from 'vitest';
import { z } from 'zod';

import { isFailure } from '@arki/failure';

import type { IdOf } from './index.js';
import type { InputOf, OperationOf } from './orpc.js';
import { defineId, keyset } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const storyId = defineId('sty_');
const storyOrder = keyset({ createdAt: 'desc', id: 'desc' });
declare const cursor: string;
const _getStory = oc.input(z.object({ id: storyId.schema })).output(z.object({ title: z.string() }));

describe('the laws the compiler holds', () => {
  it('law 3: id generation and cursor decoding return their failure, so the value is not usable before the check', () => {
    const created = storyId.create();
    // @ts-expect-error -- `create()` may return `RandomSourceUnavailable` or `UnexpectedDefect`
    const unchecked: IdOf<typeof storyId> = created;
    if (isFailure(created)) return;
    const id: IdOf<typeof storyId> = created;
    const decoded = storyOrder.decode(cursor);
    // @ts-expect-error -- `decode()` may return `InvalidCursor`, which has no `createdAt`
    const uncheckedAt: unknown = decoded.createdAt;
    if (isFailure(decoded)) return;
    const at: unknown = decoded.createdAt;
    void [unchecked, id, uncheckedAt, at];
  });

  it('law 4: an id carries its prefix exactly as given', () => {
    const story: IdOf<typeof storyId> = 'sty_abc';
    // @ts-expect-error -- a `usr_` value is not a `sty_` id
    const user: IdOf<typeof storyId> = 'usr_abc';
    // @ts-expect-error -- the prefix is used as given: `STY_` is not `sty_`
    const upper: IdOf<typeof storyId> = 'STY_abc';
    void [story, user, upper];
  });

  it("law 7: an operation's types come from its contract", () => {
    const input: InputOf<OperationOf<typeof _getStory>> = { id: 'sty_abc' };
    // @ts-expect-error -- the contract's input takes a `sty_` id, so a copy with a plain number does not fit
    const copied: InputOf<OperationOf<typeof _getStory>> = { id: 42 };
    void [input, copied];
  });
});
