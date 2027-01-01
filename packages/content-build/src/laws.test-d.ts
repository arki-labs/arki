/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, build from the folder of `content.config.ts`: the current folder is known only at run time;
 * - law 2, `vite build` fails and `vite dev` reports: which command runs is known only at run time;
 * - law 3, the build never fetches: a network call is not in the types;
 * - law 4, plain markdown, not MDX: how the text is parsed is a run-time fact;
 * - law 5, only `./vite` imports `vite`: an import graph is not in the types;
 * - law 6, the `arki-content` exit codes: a process exit code is a `number`;
 * - law 7, types written once: a restated type still compiles when it is right;
 * - laws 8 and 9, no deleted exports and minor changesets for breaks: release rules, held by review.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type * as ConfigEntry from './config.js';
import type * as PresetsEntry from './presets.js';
import type * as ViteEntry from './vite.js';
import { compileMarkdown } from './config.js';

describe('the laws the compiler holds', () => {
  it('law 4: only a boolean trustedHtml turns sanitizing off', () => {
    expectTypeOf(compileMarkdown('<b>hi</b>', { trustedHtml: true })).resolves.toHaveProperty('html');
    // @ts-expect-error -- a string is not a boolean, even 'true'
    expectTypeOf(compileMarkdown('<b>hi</b>', { trustedHtml: 'true' })).resolves.toHaveProperty('html');
    // @ts-expect-error -- `sanitize` is not an option; only `trustedHtml` turns sanitizing off
    expectTypeOf(compileMarkdown('<b>hi</b>', { sanitize: false })).resolves.toHaveProperty('html');
  });

  it('law 5: the Vite plugin is exported only from ./vite', () => {
    expectTypeOf<typeof ViteEntry>().toHaveProperty('contentPlugin');
    // @ts-expect-error -- `contentPlugin` needs `vite`, so `./config` does not export it
    expectTypeOf<typeof ConfigEntry>().toHaveProperty('contentPlugin');
    // @ts-expect-error -- `contentPlugin` needs `vite`, so `./presets` does not export it
    expectTypeOf<typeof PresetsEntry>().toHaveProperty('contentPlugin');
  });
});
