import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { inject } from 'vitest';

import type { AnyRpcClient } from '../../src/mutations/queue.ts';
import { queueRpcClient } from '../../src/orpc/queue-rpc-client.ts';
import type { QueueCallContext } from '../../src/orpc/queue-rpc-client.ts';
import type { rpcContract } from './rpc-contract.ts';

type RpcTestOptions = {
  /** Who the server sees as signed in, read on every request (a session cookie that can change). Default: `usr_alice`. */
  readonly signedInAs?: () => string | null;
  /** Where the server is. Default: the real test server. Pass `inject('deadRpcUrl')` for a lost network, `inject('notRpcUrl')` for an answer that is not RPC. */
  readonly url?: string;
};

/**
 * The package's own `queueRpcClient` over a real `RPCLink` to the real test server. The link writes the
 * `Idempotency-Key` and `Offline-Actor` headers the queue gives it, plus the signed-in user.
 */
export function createTestRpc(options: RpcTestOptions = {}): AnyRpcClient {
  const signedInAs = options.signedInAs ?? (() => 'usr_alice');
  const link = new RPCLink<QueueCallContext>({
    url: options.url ?? inject('rpcUrl'),
    headers: ({ context }) => {
      const headers = new Headers();
      if (context.idempotencyKey) headers.set('Idempotency-Key', context.idempotencyKey);
      if (context.offlineActor) headers.set('Offline-Actor', context.offlineActor);
      const user = signedInAs();
      if (user) headers.set('X-Test-User', user);
      return headers;
    },
  });
  return queueRpcClient(link);
}

/** What the real test server holds and received, read through its real `posts.list`; `reset` empties it. */
export function testServer() {
  const client: ContractRouterClient<typeof rpcContract> = createORPCClient(new RPCLink({ url: inject('rpcUrl') }));
  return {
    list: () => client.posts.list(),
    reset: () => client.testServer.reset(),
    /** Titles of the stored posts, in creation order. */
    titles: async () => {
      const { posts } = await client.posts.list();
      return posts.map(post => post.title);
    },
    /** How many requests reached the address that is not RPC. */
    notRpcRequests: async () => {
      const { notRpcRequests } = await client.posts.list();
      return notRpcRequests;
    },
    /** The idempotency keys of the requests that reached the server, in arrival order. */
    keys: async () => {
      const { received } = await client.posts.list();
      return received.map(request => request.idempotencyKey);
    },
  };
}
