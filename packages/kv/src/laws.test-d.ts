/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, seconds on `KV` and milliseconds on the idempotency cache: both are a plain `number`;
 * - law 2, the rate limiter falls back to memory: a runtime behaviour;
 * - law 3, the owner token is checked in one Lua script: a runtime behaviour on Redis;
 * - law 4, the root entry never imports `@arki/http` or `@arki/dot`: an import graph, held by the layer checks;
 * - law 5, JSDoc on every error code: held by `arki-library-check` (`ERR_E001`);
 * - law 6, logging: held by lint, not by types;
 * - law 7, beyond reads: a type written twice still compiles, so review holds the rest;
 * - law 8, no deleted exports: a review rule;
 * - law 9, minor changesets below 1.0: a release rule.
 */
import { describe, it } from 'vitest';

import { z } from '@arki/contracts';
import { isFailure } from '@arki/failure';

import type { KV } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const store: KV;

const profile = z.object({ name: z.string(), visits: z.number() });

describe('the laws the compiler holds', () => {
  it("law 7: a read's value type comes from its schema, with no type argument", async () => {
    const read = await store.get('profile:1', profile);
    if (isFailure(read) || read === undefined) return;
    read.visits satisfies number;
    // @ts-expect-error -- the schema says `visits` is a number, so the read cannot be used as a string
    read.visits satisfies string;
    // @ts-expect-error -- the schema has no `email`, so the read has none either
    void read.email;

    const many = await store.mget(['profile:1', 'profile:2'], profile);
    if (isFailure(many)) return;
    many[0]?.name satisfies string | undefined;
    // @ts-expect-error -- an `mget` entry is the schema output (or undefined), not a number
    many[0] satisfies number;
  });
});
