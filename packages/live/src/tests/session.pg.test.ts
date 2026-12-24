/**
 * Sessions on real Postgres 16 and 18, through the React provider, in real Chromium: `revoked-session`
 * (plan § 8) and an account switch while a fetch is in flight, next to `@arki/offline`'s actor-bound write queue.
 *
 * Why these tests exist: a live query refetches on its own, so it can fetch
 * at the worst moment — right as a session ends or changes hands. The
 * refetch is the authority (the procedure checks the session), the stream is
 * authorized again every `maxAgeMs`, and on an account switch the app resets
 * its queries and remounts the provider (`key`), so nothing read for one
 * account reaches the next: not data, not a fetch already in flight, not
 * table hints of the old grant, not a write queued by the old account.
 *
 * Why a browser: the offline queue keeps its writes in IndexedDB, which only a browser has. The hub, the
 * procedures and Postgres run in the Vitest process (`session.server.ts`); this page reaches them over HTTP,
 * with the session in an `authorization` header, as a real app's page would.
 */
import type { ContractRouterClient } from '@orpc/contract';
import type { RouterClient } from '@orpc/server';
import type { ReactElement } from 'react';
import { createElement } from 'react';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, inject, it, vi } from 'vitest';

import { OPERATION, operations } from '@arki/contracts/orpc';
import { orThrow } from '@arki/failure';
import { createOfflineMutationQueue } from '@arki/offline/mutations';

import type { LiveStatus } from '../index.js';
import type { SessionLab } from './session.server.js';
import { LiveProvider, useLiveQuery, useLiveStatus } from '../react.js';
import { contract, createPostInput, IMAGES } from './session.contract.js';

const labUrl = inject('sessionLabUrl');
const lab: RouterClient<SessionLab> = createORPCClient(new RPCLink({ url: `${labUrl}/lab` }));
const createPost = { [OPERATION]: operations(contract).posts.create };

describe.each(IMAGES)('%s', image => {
  const cleanups: (() => Promise<void> | void)[] = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
    vi.restoreAllMocks();
  });

  /** The page: who is signed in, the procedures over HTTP, the provider; the app itself runs in the lab. */
  async function blog(options: { readonly maxAgeMs?: number } = {}) {
    const { app } = await lab.start({ image, ...options });
    cleanups.push(() => lab.stop({ app }));
    const appUrl = `${labUrl}/apps/${app}`;

    const session: { token: string | undefined; user: 'alice' | 'bob' | null } = { token: undefined, user: null };
    /** Signs in and returns the session's token. */
    const signIn = async (user: 'alice' | 'bob'): Promise<string> => {
      const { token } = await lab.signIn({ app, user });
      session.token = token;
      session.user = user;
      return token;
    };
    // Each request carries the session of the moment it starts, like a cookie.
    const authorization = (): Record<string, string> =>
      session.token === undefined ? {} : { authorization: `Bearer ${session.token}` };
    const rpc: ContractRouterClient<typeof contract> = createORPCClient(
      new RPCLink({ url: `${appUrl}/rpc`, headers: authorization }),
    );
    const orpc = createTanstackQueryUtils(rpc);

    const statuses: LiveStatus[] = [];
    function Status(): null {
      const status = useLiveStatus();
      if (statuses.at(-1) !== status) statuses.push(status);
      return null;
    }
    function Screen(): null {
      useLiveQuery(orpc.posts.list.queryOptions());
      useLiveQuery({ ...orpc.secrets.list.queryOptions(), retry: false });
      return null;
    }
    const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
    /** `key`: the provider is remounted for each account, so the stream is authorized for it. */
    const tree = (): ReactElement =>
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          LiveProvider,
          { key: session.user ?? 'signed-out', url: `${appUrl}/api/live`, headers: authorization },
          createElement(Status),
          createElement(Screen),
        ),
      );
    const mount = () => {
      const view = render(tree());
      cleanups.push(() => view.unmount());
      return { rerender: () => view.rerender(tree()) };
    };
    const postsKey = orpc.posts.list.queryKey();
    const secretsKey = orpc.secrets.list.queryKey();
    const insertPost = (id: string, owner: 'alice' | 'bob') => lab.insertPost({ app, id, owner });
    return { app, session, signIn, rpc, queryClient, statuses, mount, postsKey, secretsKey, insertPost };
  }

  it('revoked-session: the next refetch is 401 and resets the data; the stream is refused at its next reconnect', async () => {
    // maxAgeMs is short so the re-authorization happens within the test; the wait is on the status.
    const app = await blog({ maxAgeMs: 300 });
    const token = await app.signIn('alice');
    await app.insertPost('a1', 'alice');
    app.mount();
    await waitFor(() => expect(app.queryClient.getQueryData(app.postsKey)).toEqual(['alice: a1']));
    await waitFor(() => expect(app.statuses.at(-1)).toBe('live'));
    const before = await lab.postReads({ app: app.app });

    // The session row is deleted. Sessions are a per-request table, so no procedure declares them:
    // the next write to a table the procedure reads makes it refetch, and that refetch is refused.
    await lab.endSession({ app: app.app, token });
    await app.insertPost('a2', 'alice');
    // Real Postgres under a parallel suite: the hint, the refetch and the 401 can take over waitFor's 1 s default.
    await waitFor(() => expect(app.queryClient.getQueryState(app.postsKey)?.status).toBe('error'), { timeout: 5000 });
    await waitFor(() => expect(app.queryClient.getQueryData(app.postsKey)).toBeUndefined(), { timeout: 5000 });
    await waitFor(() => expect(app.statuses.at(-1)).toBe('unauthorized'), { timeout: 5000 });
    // The hint's refetch and the reset's refetch, then nothing: no retry, no loop.
    expect((await lab.postReads({ app: app.app })) - before).toBe(2);
    expect(await lab.connections({ app: app.app })).toBe(0);
  });

  it('account switch with a fetch in flight: nothing read or queued for Alice reaches Bob', async () => {
    const app = await blog();
    await app.signIn('alice');
    await app.insertPost('a1', 'alice');
    await lab.insertSecret({ app: app.app, id: 's' });
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    // The real queue, on the browser's real IndexedDB.
    const queue = createOfflineMutationQueue({
      storageKey: `queue-${app.app}`,
      deadLetterStorageKey: `dead-${app.app}`,
      rpc: { call: (_path, input) => app.rpc.posts.create(createPostInput.parse(input)) },
      actorId: () => app.session.user,
    });
    cleanups.push(() => queue.dispose());
    const view = app.mount();
    await waitFor(() => expect(app.queryClient.getQueryData(app.postsKey)).toEqual(['alice: a1']));
    await waitFor(() => expect(app.queryClient.getQueryData(app.secretsKey)).toEqual([`s_${app.app}`]));
    await waitFor(() => expect(app.statuses.at(-1)).toBe('live'));

    // Offline, Alice queues a write.
    const queued = await queue.enqueue(createPost, { id: `${app.app}queued`, title: 'queued by alice' });
    expect(queued.status).toBe('queued');

    // A commit makes Alice's live list refetch; that fetch is held after its SELECT (Alice's rows).
    await lab.holdReads({ app: app.app });
    cleanups.push(() => lab.release({ app: app.app }));
    const started = await lab.postReads({ app: app.app });
    await app.insertPost('a2', 'alice');
    await waitFor(async () => expect(await lab.postReads({ app: app.app })).toBe(started + 1));

    // The switch, as the README says: reset the queries, remount the provider for the new account.
    const seenByBob: unknown[] = [];
    await app.signIn('bob');
    await app.insertPost('b1', 'bob');
    await lab.openReads({ app: app.app });
    const unsubscribe = app.queryClient.getQueryCache().subscribe(event => {
      if (event.type === 'updated' && event.action.type === 'success') seenByBob.push(event.query.state.data);
    });
    cleanups.push(unsubscribe);
    await app.queryClient.resetQueries();
    view.rerender();
    await lab.release({ app: app.app });

    await waitFor(() => expect(app.queryClient.getQueryData(app.postsKey)).toEqual(['bob: b1']));
    await waitFor(() => expect(app.statuses.at(-1)).toBe('live'));
    // Alice's in-flight answer never landed in Bob's cache, and her secrets are gone.
    expect(seenByBob).not.toContainEqual(['alice: a1', 'alice: a2']);
    expect(app.queryClient.getQueryData(app.secretsKey)).toBeUndefined();
    // One stream, authorized for Bob: a secrets write invalidates nothing he holds.
    await waitFor(async () => expect(await lab.connections({ app: app.app })).toBe(1));
    const invalidated: string[] = [];
    const watch = app.queryClient.getQueryCache().subscribe(event => {
      if (event.type === 'updated' && event.action.type === 'invalidate')
        invalidated.push(JSON.stringify(event.query.queryKey[0]));
    });
    cleanups.push(watch);
    await lab.insertSecret({ app: app.app, id: 's2' });
    await app.insertPost('b2', 'bob');
    await waitFor(() => expect(app.queryClient.getQueryData(app.postsKey)).toEqual(['bob: b1', 'bob: b2']));
    expect(invalidated).not.toContain(JSON.stringify(app.secretsKey[0]));

    // Back online: Alice's queued write is not sent under Bob's session.
    online.mockReturnValue(true);
    orThrow(await queue.drain());
    const dead = orThrow(await queue.deadLetter.list());
    expect(dead.map(entry => entry.lastError?.code)).toEqual(['ACTOR_MISMATCH']);
    expect(await lab.postExists({ app: app.app, id: `${app.app}queued` })).toBe(false);
  });
});
