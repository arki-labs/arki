/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, this package never defines a validator: a second validator still compiles;
 * - law 3, `AsyncSchema` and `ValidatorDefect` never become HTTP 400: a mapping is written by the caller;
 * - law 4, which error covers what: a thrown error is not in the types;
 * - law 5, where the spec types are imported from: an import graph;
 * - law 6, no validator imported in `src/`: an import graph, held by the runtime checks;
 * - law 7, no Node or Bun built-ins: an import graph;
 * - law 9, only `draft-2020-12`: the spec types the target as any string, so other targets compile;
 * - law 10, JSDoc on every error code: held by `arki-library-check`;
 * - law 12, no raw value in `AssertError`: a runtime behaviour;
 * - law 13, beyond the return type: an async refinement is not in a schema's type, so the runtime throws E005;
 * - law 14, every check of an unknown value is a schema: a hand-written guard still compiles.
 */
import { describe, it } from 'vitest';
import { z } from 'zod';

import { isFailure } from '@arki/failure';

import { assert, ensure, is, parse, parseAsync } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const Port = z.object({ port: z.string().transform(Number) });
type PortOutput = z.output<typeof Port>;
declare const raw: unknown;

describe('the laws the compiler holds', () => {
  it('law 2: `parse` returns the output or a failure, so the output is not usable before the check', () => {
    const parsed = parse(Port, raw);
    // @ts-expect-error -- the result may be a failure such as `InvalidInput`, not yet the output
    const unchecked: PortOutput = parsed;
    if (isFailure(parsed)) return;
    const checked: PortOutput = parsed;
    void [unchecked, checked];
  });

  it('law 8: `parseAsync` resolves to the output or a failure, so the output is not usable before the check', async () => {
    const parsed = await parseAsync(Port, raw);
    // @ts-expect-error -- the resolved value may be a failure, not yet the output
    const unchecked: PortOutput = parsed;
    if (isFailure(parsed)) return;
    const checked: PortOutput = parsed;
    void [unchecked, checked];
  });

  it('law 11: `assert` narrows to the input and never transforms, `ensure` returns the output', () => {
    const value: unknown = raw;
    assert(value, Port);
    const input: string = value.port;
    // @ts-expect-error -- `assert` does not transform: `port` is still the input string
    const transformed: number = value.port;
    const output: number = ensure(raw, Port).port;
    // @ts-expect-error -- `ensure` returns the output: `port` is the transformed number
    const untransformed: string = ensure(raw, Port).port;
    void [input, transformed, output, untransformed];
  });

  it('law 13: `is`, `assert` and `ensure` are sync, so none returns a Promise', () => {
    const matched: boolean = is(raw, Port);
    // @ts-expect-error -- `is` answers at once, not through a Promise
    const pendingMatch: Promise<boolean> = is(raw, Port);
    const port: PortOutput = ensure(raw, Port);
    // @ts-expect-error -- `ensure` returns the output at once, not through a Promise
    const pendingPort: Promise<PortOutput> = ensure(raw, Port);
    void [matched, pendingMatch, port, pendingPort];
  });

  it('law 15: `assert` is a function declaration, so calling it by name narrows without TS2775', () => {
    const named: unknown = raw;
    assert(named, Port);
    const port: string = named.port;
    const alias = assert;
    const aliased: unknown = raw;
    // @ts-expect-error -- TS2775: an unannotated alias cannot narrow, which is why `assert` is a declaration
    alias(aliased, Port);
    void port;
  });
});
