/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * This package has no test runner: `describe` and `it` below are plain functions that tsc
 * reads, and nothing runs them.
 *
 * Not held by types:
 * - law 1, beyond the `theme` prop: whether the editor reads global state is not in the types;
 * - law 2, beyond the return type: TypeScript does not type what a function throws;
 * - law 3, no highlighting for `toml` and `text`: a runtime behaviour of the editor;
 * - law 4, no React import in the `themes` entry: an import graph, held by the runtime checks;
 * - law 5, `react` as a peer dependency and the bundler need: package.json and library-check;
 * - laws 6 to 8: how the package is written and released, not what a caller can type.
 */
import type { ComponentProps } from 'react';

import type { CodeEditor } from './editor.js';
import type { ThemeConfig } from './themes.js';
import { getTheme, themeMap } from './themes.js';

// Compile-time only: nothing calls these.
const describe = (name: string, body: () => void): readonly [string, () => void] => [name, body];
const it = describe;

describe('the laws the compiler holds', () => {
  it('law 1: the app passes the theme in as a CodeMirror extension, not a theme id the editor looks up', () => {
    const themed: ComponentProps<typeof CodeEditor> = { value: '{}', theme: getTheme('dracula').extension };
    // @ts-expect-error -- `theme` takes the extension from `getTheme(id)`; the editor resolves no id itself
    const byId: ComponentProps<typeof CodeEditor> = { value: '{}', theme: 'dracula' };
    void [themed, byId];
  });

  it('law 2: getTheme always gives a ThemeConfig, so no caller checks for a missing theme', () => {
    const theme: ThemeConfig = getTheme('nord');
    // @ts-expect-error -- a plain map lookup may miss; `getTheme` is the one that falls back
    const lookedUp: ThemeConfig = themeMap.get('nord');
    void [theme, lookedUp];
  });
});
