import { cleanup, render, screen } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { dehydrate, QueryClient as SourceClient, useIsRestoring, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { orThrow } from '@arki/failure';

import type { CacheOnlyConfig, OfflineRuntime } from '../../src/preset/createOfflineRuntime.ts';
import { createOfflineRuntime } from '../../src/preset/createOfflineRuntime.ts';
import { createIdbPersister } from '../../src/query/idb-persister.ts';
import { useForgetOtherUsersQueries } from '../../src/query/useForgetOtherUsersQueries.ts';

// Real IndexedDB, real localStorage and real React in real Chromium. The runtime's browser Provider must do
// what PersistedQueryClientProvider does after a restore; these tests drive it only through its public API.

const runtimes: OfflineRuntime[] = [];

afterEach(() => {
  cleanup();
  for (const runtime of runtimes.splice(0)) runtime.dispose();
});

const BUSTER = 'build-7';
const HOUR = 60 * 60_000;

function uniqueAppId(name: string): string {
  return `preset-${name}-${crypto.randomUUID()}`;
}

/** The IndexedDB key `createOfflineRuntime` stores its cache under. */
function storageKeyOf(appId: string): string {
  return `arki-offline-query:${appId}`;
}

/** Stores a cache for `appId` as the runtime on an earlier page load would have left it. */
async function storeCache(appId: string, fill: (source: QueryClient) => void): Promise<void> {
  const source = new SourceClient();
  fill(source);
  const persister = createIdbPersister({ storageKey: storageKeyOf(appId) });
  orThrow(await persister.persistClientNow({ timestamp: Date.now(), buster: BUSTER, clientState: dehydrate(source) }));
}

async function storedQueries(appId: string): Promise<[unknown, unknown][] | undefined> {
  const stored = await createIdbPersister({ storageKey: storageKeyOf(appId) }).restoreClient();
  return stored?.clientState.queries.map(query => [query.queryKey, query.state.data]);
}

function runtime(appId: string, extra: Pick<CacheOnlyConfig, 'shouldPersistQuery'> = {}) {
  const offline = createOfflineRuntime({
    tier: 'cache-only',
    appId,
    buster: BUSTER,
    queryDefaults: { queries: { staleTime: HOUR, retry: false } },
    ...extra,
  });
  runtimes.push(offline);
  return offline;
}

/** Shows `restored` once the stored cache is back in memory. */
function RestoredMarker() {
  return useIsRestoring() ? null : <p>restored</p>;
}

function Item({ queryFn }: { queryFn: () => Promise<string> }) {
  const { data } = useQuery({ queryKey: ['item'], queryFn });
  return <p>{data ?? 'none'}</p>;
}

describe('createOfflineRuntime Provider: restored data', () => {
  // Restored data keeps the time it was fetched. Within its staleTime it counted as fresh and never
  // refetched, so a reload just after a change showed the data from before it.
  it('refetches a query whose stored data was fetched before this page load', async () => {
    const appId = uniqueAppId('old');
    await storeCache(appId, source => {
      source.setQueryData(['item'], 'stored', { updatedAt: performance.timeOrigin - 60_000 });
    });
    const offline = runtime(appId);
    const queryFn = vi.fn(() => Promise.resolve('from the server'));

    render(
      <offline.Provider>
        <Item queryFn={queryFn} />
      </offline.Provider>,
    );

    expect(await screen.findByText('from the server')).toBeTruthy();
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it('leaves alone data this page load fetched', async () => {
    const appId = uniqueAppId('new');
    await storeCache(appId, source => {
      source.setQueryData(['item'], 'fetched now', { updatedAt: Date.now() });
    });
    const offline = runtime(appId);
    const queryFn = vi.fn(() => Promise.resolve('from the server'));

    render(
      <offline.Provider>
        <RestoredMarker />
        <Item queryFn={queryFn} />
      </offline.Provider>,
    );

    await screen.findByText('restored');
    expect(await screen.findByText('fetched now')).toBeTruthy();
    expect(offline.queryClient.getQueryState(['item'])?.isInvalidated).toBe(false);
    expect(queryFn).not.toHaveBeenCalled();
  });
});

describe('createOfflineRuntime Provider: writes after a mutation', () => {
  // The persister's own writes wait up to a second. A reload right after a change restored the old answer.
  it('stores the change a settled mutation made at once, with the runtime buster and filter', async () => {
    const appId = uniqueAppId('mutation');
    const offline = runtime(appId, { shouldPersistQuery: query => query.queryKey[0] !== 'private' });

    function Save() {
      const queryClient = useQueryClient();
      const save = useMutation({
        mutationFn: async () => {
          await new Promise(resolve => setTimeout(resolve, 20));
          return 'changed';
        },
        onSuccess: value => {
          queryClient.setQueryData(['item'], value);
          queryClient.setQueryData(['private'], 'never stored');
        },
      });
      return (
        <button type="button" onClick={() => save.mutate()}>
          save
        </button>
      );
    }

    render(
      <offline.Provider>
        <RestoredMarker />
        <Save />
      </offline.Provider>,
    );
    await screen.findByText('restored');
    screen.getByText('save').click();

    // Well before the throttled write, which waits a second after the one the mutation's start made.
    await vi.waitFor(
      async () => {
        const stored = await createIdbPersister({ storageKey: storageKeyOf(appId) }).restoreClient();
        expect(stored?.buster).toBe(BUSTER);
        expect(await storedQueries(appId)).toEqual([[['item'], 'changed']]);
      },
      { timeout: 500, interval: 25 },
    );
  });
});

function Owner({ userId }: { userId: string | null | undefined }) {
  useForgetOtherUsersQueries(userId);
  return null;
}

describe('useForgetOtherUsersQueries under the runtime Provider', () => {
  /**
   * Renders right after the runtime is created, so the restore is still running at mount: the hook must
   * wait for it, or the late restore would bring the last user's answers back into memory.
   */
  async function renderWithStoredAnswer(options: { owner: string; userId: string | null }) {
    const appId = uniqueAppId('owner');
    const ownerKey = `${storageKeyOf(appId)}-owner`;
    localStorage.setItem(ownerKey, options.owner);
    await storeCache(appId, source => {
      source.setQueryData(['answer'], 'stored answer', { updatedAt: Date.now() });
    });
    const offline = runtime(appId);
    render(
      <offline.Provider>
        <RestoredMarker />
        <Owner userId={options.userId} />
      </offline.Provider>,
    );
    await screen.findByText('restored');
    return { appId, client: offline.queryClient, owner: () => localStorage.getItem(ownerKey) };
  }

  it("drops another user's answers from memory and storage when a new account signs in", async () => {
    const { appId, client, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: 'usr_b' });

    await vi.waitFor(() => expect(client.getQueryData(['answer'])).toBeUndefined());
    await vi.waitFor(async () => expect((await storedQueries(appId)) ?? []).not.toContainEqual([['answer'], 'stored answer']));
    expect(owner()).toBe('usr_b');
  });

  it("drops the last user's answers on sign-out", async () => {
    const { client, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: null });

    await vi.waitFor(() => expect(client.getQueryData(['answer'])).toBeUndefined());
    expect(owner()).toBe('');
  });

  it('keeps the answers for the same user', async () => {
    const { appId, client, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: 'usr_a' });

    expect(client.getQueryData(['answer'])).toBe('stored answer');
    expect(await storedQueries(appId)).toEqual([[['answer'], 'stored answer']]);
    expect(owner()).toBe('usr_a');
  });
});
