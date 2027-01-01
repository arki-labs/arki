/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Held elsewhere by type tests: every public type and every README promise about it: `types.test-d.ts`.
 *
 * Not held by types:
 * - law 1, a public type has an assertion: a review rule about `types.test-d.ts`;
 * - law 2, a README promise is an assertion: a review rule, the assertions live in `types.test-d.ts`;
 * - law 3, types are cheap: instantiation counts, measured by `bun run bench`;
 * - law 4, no `any` in a public signature: held by lint and review;
 * - law 5, no `node:*` in the portable entries: an import graph, held by the runtime checks;
 * - law 6, tiny runtime code that runs on Hermes: held by `bun run test:runtimes`;
 * - law 7, `once` and `lazyObject` behaviour: runtime behaviour, tested in `lazy.test.ts`;
 * - law 8, beyond paths: that a helper does not grow past plain objects is a review rule;
 * - law 9, no deleted exports: a review rule.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { PathValue, RecordToPath } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
type Config = { readonly http: { readonly port: number; readonly hosts: readonly string[] } };

describe('the laws the compiler holds', () => {
  it('law 8: a path goes through plain objects by string key, never into an array', () => {
    expectTypeOf<PathValue<Config, 'http.port'>>().toEqualTypeOf<number>();
    expectTypeOf<PathValue<Config, 'http.hosts'>>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<RecordToPath<Config>>().toEqualTypeOf<'http' | 'http.port' | 'http.hosts'>();
    // @ts-expect-error -- `length` is an array member, not a key of a plain object
    expectTypeOf<PathValue<Config, 'http.hosts.length'>>();
    // @ts-expect-error -- `0` is an array index, not a key of a plain object
    expectTypeOf<PathValue<Config, 'http.hosts.0'>>();
  });
});
