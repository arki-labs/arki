/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Held elsewhere by type tests: what `with` steps add to `run`'s context, in order: `with.test-d.ts`.
 *
 * Not held by types:
 * - law 2, `main` never exits the process: a runtime behaviour, checked by the tests;
 * - law 3, a failure is returned, not thrown: TypeScript does not type what a function throws;
 * - law 4, beyond the set of codes: that a code keeps its meaning is a promise, not a type;
 * - law 5, beyond the type: that every written envelope has every key is checked by the envelope tests;
 * - law 6, help never runs a command: a runtime behaviour;
 * - law 7, stdout belongs to the envelope: held by lint (`no-console`) and review, not by types;
 * - law 8, no logging setup: held by review, not by types.
 */
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import type { Envelope, ExitCodeValue } from './index.js';
import { defineCommand, ExitCode } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const meta = { schema: 'arki.cli/1', version: '1.0.0', durationMs: 0, dryRun: false } as const;

describe('the laws the compiler holds', () => {
  it('law 1: input is inferred from the schema, so a key it lacks does not compile', () => {
    defineCommand({
      describe: 'greet',
      input: z.object({ name: z.string() }),
      args: ['name'],
      run: ({ input }) => {
        expectTypeOf(input).toEqualTypeOf<{ name: string }>();
        // @ts-expect-error -- `nam` is not a key of the input schema
        return input.nam;
      },
    });
    defineCommand({
      describe: 'greet, wrong positional',
      input: z.object({ name: z.string() }),
      // @ts-expect-error -- `args` names only keys of the input schema
      args: ['nam'],
      run: ({ input }) => input.name,
    });
  });

  it('law 4: an exit code is one of the named codes', () => {
    expectTypeOf<ExitCodeValue>().toEqualTypeOf<0 | 1 | 2 | 3 | 4 | 5 | 130>();
    const usage: ExitCodeValue = ExitCode.usage;
    void usage;
    // @ts-expect-error -- 6 is not an exit code of `@arki/cli`
    const unknown: ExitCodeValue = 6;
    void unknown;
  });

  it('law 5: an envelope has every key', () => {
    const full: Envelope<string> = { ok: true, command: ['greet'], data: 'hi', error: null, meta };
    void full;
    // @ts-expect-error -- an envelope without `error` would break a `jq '.error'` filter
    const missing: Envelope<string> = { ok: true, command: ['greet'], data: 'hi', meta };
    void missing;
  });
});
