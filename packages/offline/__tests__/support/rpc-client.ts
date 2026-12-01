import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { inject } from 'vitest';

import { QueueTransportUnavailable } from '../../src/mutations/failures.ts';
import type { AnyRpcClient } from '../../src/mutations/queue.ts';
import type { rpcContract } from './rpc-contract.ts';

/** What one call tells the link to put in its request headers. */
type CallHeaders = {
  readonly idempotencyKey: string | undefined;
  readonly offlineActor: string | undefined;
  readonly user: string | null;
};

type RpcTestOptions = {
  /** Who the server sees as signed in, read on every request (a session cookie that can change). Default: `usr_alice`. */
  readonly signedInAs?: () => string | null;
  /** Where the server is. Default: the real test server. Pass `inject('deadRpcUrl')` for a lost network, `inject('notRpcUrl')` for an answer that is not RPC. */
  readonly url?: string;
};

/**
 * The queue's `AnyRpcClient` over a real `RPCLink` to the real test server. It passes the `Idempotency-Key` and
 * `Offline-Actor` headers the queue gives it, plus the signed-in user. A request that never reaches a server
 * (the fetch itself fails) is the transport failure the queue retries.
 */
export function createTestRpc(options: RpcTestOptions = {}): AnyRpcClient {
  const signedInAs = options.signedInAs ?? (() => 'usr_alice');
  const link = new RPCLink<CallHeaders>({
    url: options.url ?? inject('rpcUrl'),
    headers: ({ context }) => {
      const headers = new Headers();
      if (context.idempotencyKey) headers.set('Idempotency-Key', context.idempotencyKey);
      if (context.offlineActor) headers.set('Offline-Actor', context.offlineActor);
      if (context.user) headers.set('X-Test-User', context.user);
      return headers;
    },
  });
  return {
    async call(path, input, headers) {
      try {
        return await link.call(path, input, {
          context: { idempotencyKey: headers?.['Idempotency-Key'], offlineActor: headers?.['Offline-Actor'], user: signedInAs() },
        });
      } catch (error) {
        if (error instanceof TypeError) return QueueTransportUnavailable();
        throw error;
      }
    },
  };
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
    /** The idempotency keys of the requests that reached the server, in arrival order. */
    keys: async () => {
      const { received } = await client.posts.list();
      return received.map(request => request.idempotencyKey);
    },
  };
}
