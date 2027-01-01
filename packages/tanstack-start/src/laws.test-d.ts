/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond inputs and edits: that nobody writes a type at the call site is a review rule;
 * - law 2, a browser-safe contract module: an import graph, not a type;
 * - law 3, a contract key the utils would shadow: refused at run time by `operations()`;
 * - law 4, beyond a literal apply: a function already typed `=> void` may still be async, so the runtime refuses it (`ARKI_TANSTACK_START_E003`);
 * - law 5, rollback restores only owned values: a runtime behaviour;
 * - law 6, a missing or malformed DSN disables error reporting: a runtime behaviour;
 * - law 7, no `@sentry/*` import before the DSN check: an import graph, held by the bundle tests;
 * - law 8, entries split by where they run: the export conditions, not types;
 * - law 9, the devtools body is gated by `import.meta.env.DEV`: a build-time fact.
 */
import type { ContractRouterClient } from '@orpc/contract';
import { oc } from '@orpc/contract';
import { describe, expectTypeOf, it } from 'vitest';

import { z } from '@arki/contracts';

import { TANSTACK_START_PLUGIN_ERROR_CODES } from './dot.js';
import { createOrpcUtils } from './orpc/client.js';
import { useOptimisticMutation } from './orpc/optimistic.js';

const post = z.object({ id: z.string(), title: z.string() });
const contract = {
  posts: {
    get: oc.input(z.object({ id: z.string() })).output(post),
    rename: oc.input(z.object({ id: z.string(), title: z.string() })).output(post),
  },
};

// Compile-time only: tsc checks this file, vitest does not run it.
declare const client: ContractRouterClient<typeof contract>;
const orpc = createOrpcUtils(contract, client);

describe('the laws the compiler holds', () => {
  it('law 1: inputs and cache edits come from the contract, so a wrong one does not compile', async () => {
    await orpc.posts.get.call({ id: 'p1' });
    // @ts-expect-error -- the contract says `id` is a string
    await orpc.posts.get.call({ id: 1 });

    useOptimisticMutation(orpc.posts.rename, {
      apply: (cache, input) => {
        cache.update(orpc.posts.get, { id: input.id }, current => ({ ...current, title: input.title }));
        // @ts-expect-error -- the edit must return a `post`, and `title` is a string
        cache.update(orpc.posts.get, { id: input.id }, current => ({ ...current, title: 1 }));
        // @ts-expect-error -- `rename` takes no `body`, so its input has none
        void input.body;
      },
    });
  });

  it('law 4: `apply` is synchronous, so an async apply does not compile', () => {
    useOptimisticMutation(orpc.posts.rename, {
      apply: (cache, input) => cache.update(orpc.posts.get, { id: input.id }, current => current),
    });
    // A sync apply may return something else; only a Promise is refused.
    useOptimisticMutation(orpc.posts.rename, {
      apply: (cache, input) =>
        [input.id].map(id => {
          cache.update(orpc.posts.get, { id }, current => current);
          return id;
        }),
    });
    useOptimisticMutation(orpc.posts.rename, {
      // @ts-expect-error -- `apply` only records edits; async work belongs in the procedure
      apply: async (cache, input) => {
        await Promise.resolve();
        cache.update(orpc.posts.get, { id: input.id }, current => current);
      },
    });
    useOptimisticMutation(orpc.posts.rename, {
      // @ts-expect-error -- a Promise on any branch is refused too
      apply: (_cache, input) => (input.id === '' ? undefined : Promise.resolve()),
    });
  });

  it('law 10: the Dot plugin codes are literals, so a renumbered code does not compile here', () => {
    expectTypeOf(TANSTACK_START_PLUGIN_ERROR_CODES.cronSecretInvalid).toEqualTypeOf<'ARKI_TANSTACK_START_PLUGIN_E001'>();
    expectTypeOf(TANSTACK_START_PLUGIN_ERROR_CODES.corsInvalid).toEqualTypeOf<'ARKI_TANSTACK_START_PLUGIN_E002'>();
    // @ts-expect-error -- `corsInvalid` is E002, never another number
    expectTypeOf(TANSTACK_START_PLUGIN_ERROR_CODES.corsInvalid).toEqualTypeOf<'ARKI_TANSTACK_START_PLUGIN_E003'>();
  });
});
