/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, no React in the root entry: an import graph, held by the entry tests;
 * - law 2, beyond the return types: a function does not type what it throws;
 * - law 3, an invalid `Date` is listed without `<lastmod>`: an Invalid Date is still a `Date`;
 * - law 4, XML and script escaping: a runtime behaviour;
 * - law 5, optional peers imported only by their entries: an import graph;
 * - law 6, `./react` is bundler-only: a build setting;
 * - law 7, types written once: a restated type still compiles when it is right;
 * - law 8, no deleted export: a release rule.
 */
import { describe, it } from 'vitest';

import type { SitemapEntry } from './index.js';
import { renderRobotsTxt, renderSitemapIndex, renderUrlset, robotsTxtResponse, sitemapResponse } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const entries: readonly SitemapEntry[];

describe('the laws the compiler holds', () => {
  it('law 2: a builder returns a string or a `Response` at once, never a Promise', () => {
    const xml: string = renderUrlset(entries);
    const index: string = renderSitemapIndex(entries);
    const robots: string = renderRobotsTxt({ baseUrl: 'https://example.com' });
    const response: Response = sitemapResponse({ entries });
    const robotsResponse: Response = robotsTxtResponse({ baseUrl: 'https://example.com' });
    // @ts-expect-error -- `renderUrlset` returns the XML text itself, not a Promise of it
    const pending: Promise<string> = renderUrlset(entries);
    // @ts-expect-error -- `sitemapResponse` returns the `Response` itself, not a Promise of it
    const pendingResponse: Promise<Response> = sitemapResponse({ entries });
    void [xml, index, robots, response, robotsResponse, pending, pendingResponse];
  });
});
