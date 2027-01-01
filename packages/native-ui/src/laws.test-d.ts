/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * This package has no test runner: `describe` and `it` below are plain functions that tsc
 * reads, and nothing runs them.
 *
 * Not held by types:
 * - law 1, native only: which platform imports the package is not in the types;
 * - law 3, one export path per component and a root that re-exports every value: held by `package.json` and library-check;
 * - law 4, no React Native import in the helpers: an import graph, held by the Hermes smoke run;
 * - law 6, the peer dependencies: held by `package.json`;
 * - law 7, compiled code and copied components: a packaging choice;
 * - law 8, an export entry, a README row and a `docs/api.md` entry per component: held by library-check;
 * - law 9, types written once: a restated type still compiles when it is right;
 * - law 10, no deleted public export: a review rule.
 */
import type { ComponentProps } from 'react';

import type { Button } from './index.js';
import { isValidHexColor } from './index.js';

// Compile-time only: nothing calls these.
const describe = (name: string, body: () => void): readonly [string, () => void] => [name, body];
const it = describe;

describe('the laws the compiler holds', () => {
  it('law 2: a component is styled by a `className` string', () => {
    const styled: ComponentProps<typeof Button> = { className: 'px-4 py-2' };
    // @ts-expect-error -- `className` is a NativeWind class string, not a style object
    const styleObject: ComponentProps<typeof Button> = { className: { paddingLeft: 16 } };
    void [styled, styleObject];
  });

  it('law 5: `isValidHexColor` returns a boolean, not a color or a throw', () => {
    const valid: boolean = isValidHexColor('#a1b2c3');
    // @ts-expect-error -- the check answers true or false; it does not hand back the color
    const color: string = isValidHexColor('#a1b2c3');
    void [valid, color];
  });
});
