/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the root: one file per component and its `exports` row are held by `arki-library-check`;
 * - law 2, semantic tokens only: a class name is a plain string;
 * - law 3, one theme per app: a fact about the app, not a type;
 * - law 4, no new tokens without confirmation: a review rule;
 * - law 5, built on `@base-ui/react` with `cva` and `cn`: a type cannot see how a component is built;
 * - law 6, a part outside its parent throws `ARKI_UI_E001`: React context is read at runtime;
 * - law 7, `'use client'` on stateful files: a directive string, held by lint and review;
 * - law 8, no deleted exports: a review rule;
 * - law 9, theme, icons and hooks from their own packages: an import graph, not a type;
 * - law 10, no `console.log`: held by lint;
 * - law 11, `src/theme/script.ts` imports nothing: the function is turned into a string at runtime, so only the theme tests can see a broken one;
 * - law 12, `ThemeProvider` and `themeDetectionFn` agree and never throw: runtime behaviour, held by the tests.
 */
import { describe, expectTypeOf, it } from 'vitest';

describe('the laws the compiler holds', () => {
  it('law 1: there is no root import, every component is its own subpath', async () => {
    const button = await import('@arki/ui/button');
    expectTypeOf(button.Button).toBeFunction();
    // @ts-expect-error -- `@arki/ui` has no root entry: import the component's subpath
    await import('@arki/ui');
  });
});
