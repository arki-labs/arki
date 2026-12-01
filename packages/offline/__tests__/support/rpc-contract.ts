import { oc } from '@orpc/contract';
import { z } from 'zod';

import { offlineSafe } from '../../src/orpc/offline-safe-marker.ts';

/** What a client sends to create a post. Its title decides how the test server answers (see `rpc-server.ts`). */
export const createPostInput = z.object({ title: z.string() });

/**
 * The contract of the real oRPC server the mutation tests talk to. `posts.create` is `offlineSafe`, so the
 * package's own `idempotency` middleware guards it. `posts.list` shows what the server holds and which
 * requests it received. `testServer.reset` empties the server between tests.
 */
export const rpcContract = {
  posts: {
    create: offlineSafe(oc.input(createPostInput).output(z.object({ id: z.string() }))),
    list: oc.output(
      z.object({
        /** The posts stored, in the order they were created. */
        posts: z.array(z.object({ id: z.string(), title: z.string(), authorId: z.string() })),
        /** Every `posts.create` request that reached the server, even ones the idempotency cache answered or the handler refused. */
        received: z.array(z.object({ idempotencyKey: z.string().nullable(), title: z.string() })),
        /** How many requests reached the server's address that is not RPC (`notRpcUrl`). */
        notRpcRequests: z.number(),
      }),
    ),
  },
  testServer: {
    reset: oc.output(z.null()),
  },
};
