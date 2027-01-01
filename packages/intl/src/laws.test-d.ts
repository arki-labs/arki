/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the result type: that a lookup does not throw is not in the types;
 * - law 2, the English URL comes back unchanged: both are a plain `string`, a runtime behaviour;
 * - law 3, the fallback and `__proto__`: a locale is any `string`, the runtime picks the bag;
 * - law 4, only `@arki/intl/tanstack-start` imports React: an import graph;
 * - law 5, no plural, date or number formatting: what a package leaves out is not in the types;
 * - law 6, the built-in locales and their fallback test: a process rule;
 * - law 7, write each type once: a restated type still compiles when it is right;
 * - laws 8 and 9, exports and changesets: process rules.
 */
import { describe, it } from 'vitest';

import { SlugRegistry } from './slug-registry.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const registry = new SlugRegistry([
  { resourceId: 'bmi-calculator', resourceKind: 'tool', locale: 'de', slug: 'bmi-rechner' },
]);

describe('the laws the compiler holds', () => {
  it('law 1: a lookup that finds nothing is `undefined`, so the caller checks it', () => {
    const slug = registry.getSlug('bmi-calculator', 'de');
    if (slug !== undefined) {
      const found: string = slug;
      void found;
    }
    // @ts-expect-error -- the slug may be missing, and the result says so with `undefined`
    const unchecked: string = registry.getSlug('bmi-calculator', 'de');
    // @ts-expect-error -- the reverse lookup may find nothing too
    const id: string = registry.getResourceId('bmi-rechner', 'de');
    void [unchecked, id];
  });
});
