/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the returned failure: TypeScript does not type what a function throws;
 * - law 2, DOCTYPE and entities are refused: a check on the text, held by the parser tests;
 * - law 3, the default limits: numbers inside the parser, held by the parser tests;
 * - law 4, no framework dependency: an import graph, held by the dependency checks;
 * - law 5, beyond the input type: the lists being sorted copies is a runtime behaviour;
 * - law 6, JSDoc on every error code: held by library-check;
 * - laws 7 to 9: how the package is written and released, not what a caller can type.
 */
import { describe, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { GeneratedCollections } from './index.js';
import type { Feed } from './rss/index.js';
import { contentQueries } from './index.js';
import { parseFeed } from './rss/index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const xml: string;
declare const generated: GeneratedCollections;
declare const frozenPosts: readonly { slug: string; publishedAt: Date }[];

describe('the laws the compiler holds', () => {
  it('law 1: parseFeed returns a failure, so the result is not a Feed before the check', () => {
    const parsed = parseFeed(xml);
    // @ts-expect-error -- the result may be a feed failure, not yet a Feed
    const unchecked: Feed = parsed;
    if (isFailure(parsed)) return;
    const feed: Feed = parsed;
    void [unchecked, feed];
  });

  it('law 5: contentQueries reads its input as readonly lists, so it cannot sort them in place', () => {
    const { posts } = contentQueries({ allPosts: frozenPosts });
    posts.sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
    const copy = [...(generated.allPosts ?? [])].sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
    // @ts-expect-error -- an input collection is a readonly list: it has no in-place `sort`
    generated.allPosts?.sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
    void copy;
  });
});
