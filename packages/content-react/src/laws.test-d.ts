/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the failure's type: TypeScript does not type what a hook throws;
 * - law 2, a newer search aborts the older one: a runtime behaviour of the hook;
 * - law 3, one bundler-only entry: the `exports` map in package.json, held by library-check;
 * - law 4, no MDX compiler and no index builder: an import graph, held by the dependency checks;
 * - law 5, `react` as a peer dependency: package.json, held by library-check;
 * - law 6, JSDoc on every error code: held by library-check;
 * - laws 7 to 9: how the package is written and released, not what a caller can type.
 */
import { describe, it } from 'vitest';

import type { useSearch } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const search: ReturnType<typeof useSearch>;

describe('the laws the compiler holds', () => {
  it('law 1: useSearch hands back its failure as a value, one of two codes', () => {
    const { failure } = search;
    if (failure === undefined) return;
    const unavailable = failure.code === 'content_react.search_unavailable';
    const malformed = failure.code === 'content_react.search_response_malformed';
    // @ts-expect-error -- the failure is `SearchUnavailable` or `SearchResponseMalformed`; no other code comes back
    const unknown = failure.code === 'content_react.search_failed';
    void [unavailable, malformed, unknown];
  });
});
