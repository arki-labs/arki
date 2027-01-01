import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { describe, expect, it } from 'vitest';

import { createBackend, postsContract, servePosts } from './__fixtures__/posts';
import { isomorphicRpcLink } from './client';
import { TANSTACK_START_ERROR_CODES } from '../errors';

/**
 * WHY: route loaders run in a server render and in the browser with one client. In a server render the
 * call must reach the request's own in-process client (it holds the visitor's cookie); an HTTP call to
 * the app's own `/api` would arrive signed out. In the browser it must go over HTTP.
 */
function servedOverHttp(title: string) {
  const impl = implement(postsContract);
  const router = impl.router({
    posts: {
      list: impl.posts.list.handler(() => ({ items: [], nextCursor: null })),
      get: impl.posts.get.handler(({ input }) => ({ id: input.id, title })),
      reaction: impl.posts.reaction.handler(() => null),
      create: impl.posts.create.handler(({ input }) => ({ id: 'srv_1', ...input })),
      react: impl.posts.react.handler(() => null),
    },
    health: { ping: impl.health.ping.handler(() => 'pong' as const) },
  });
  const handler = new RPCHandler(router);
  return new RPCLink({
    url: 'http://app.test/api/orpc',
    fetch: async request => {
      const served = await handler.handle(request, { prefix: '/api/orpc' });
      return served.matched ? served.response : new Response('not found', { status: 404 });
    },
  });
}

describe('isomorphicRpcLink', () => {
  it('calls the request rpc in-process during a server render', async () => {
    const backend = createBackend();
    const { client: requestRpc } = servePosts(backend);
    const link = isomorphicRpcLink({ requestRpc: () => requestRpc, browser: servedOverHttp('over HTTP') });
    const client: ContractRouterClient<typeof postsContract> = createORPCClient(link);

    await expect(client.posts.get({ id: 'p1' })).resolves.toEqual({ id: 'p1', title: 'From server' });
    expect(backend.get).toHaveBeenCalledOnce();
  });

  // WHY: an app whose gateway builds the request's client on demand (`rpc.client(headers)` is async) hands
  // over a promise. The call must wait for that client, never fall through to HTTP (signed out) or throw.
  it('waits for a request rpc the app builds on demand', async () => {
    const backend = createBackend();
    const { client: requestRpc } = servePosts(backend);
    const link = isomorphicRpcLink({ requestRpc: () => Promise.resolve(requestRpc), browser: servedOverHttp('over HTTP') });
    const client: ContractRouterClient<typeof postsContract> = createORPCClient(link);

    await expect(client.posts.get({ id: 'p1' })).resolves.toEqual({ id: 'p1', title: 'From server' });
    expect(backend.get).toHaveBeenCalledOnce();
  });

  it('calls over HTTP in the browser, where there is no request rpc', async () => {
    const link = isomorphicRpcLink({ requestRpc: () => null, browser: servedOverHttp('over HTTP') });
    const client: ContractRouterClient<typeof postsContract> = createORPCClient(link);

    await expect(client.posts.get({ id: 'p1' })).resolves.toEqual({ id: 'p1', title: 'over HTTP' });
  });

  it('fails loudly when the request rpc lacks the procedure, instead of calling something else', async () => {
    const link = isomorphicRpcLink({ requestRpc: () => ({ posts: {} }), browser: servedOverHttp('over HTTP') });
    const client: ContractRouterClient<typeof postsContract> = createORPCClient(link);

    await expect(client.posts.get({ id: 'p1' })).rejects.toThrow(/no procedure at posts.get/);
    await expect(client.posts.get({ id: 'p1' })).rejects.toMatchObject({ code: TANSTACK_START_ERROR_CODES.requestRpcMissingProcedure });
  });
});
