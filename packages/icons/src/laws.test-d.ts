/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, no hand-drawn icon: an SVG drawn by hand has the same type as a wrapped one;
 * - law 2, beyond the root's exports: whether a Phosphor-only app loads another set is a bundling
 *   behaviour, held by the entry layout in `package.json`;
 * - law 3, one defaults provider per design system: a second provider still compiles;
 * - law 4, `~icons/...` stays off the default entries: an import graph;
 * - law 5, the `/flags/<size>/<code>.svg` path: a URL is a `string`, a runtime behaviour;
 * - law 6, never delete an export: a process rule;
 * - law 7, no `@arki/*` dependency and `react` as a peer: `package.json` fields.
 */
import { describe, it } from 'vitest';

import { siGithub } from './brands/index.js';
import * as root from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.

describe('the laws the compiler holds', () => {
  it('law 2: the root is Phosphor, and another set comes from its own subpath', () => {
    void root.ArrowRight;
    void siGithub.svg;
    // @ts-expect-error -- the root exports no brand icon: brands live on `@arki/icons/brands`
    void root.siGithub;
  });
});
