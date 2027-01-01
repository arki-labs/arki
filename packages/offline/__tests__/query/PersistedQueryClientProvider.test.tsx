import { cleanup, render, screen } from '@testing-library/react';
import { dehydrate, QueryClient, QueryClientProvider, useIsRestoring, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { orThrow } from '@arki/failure';

import type { IdbPersister } from '../../src/query/idb-persister.ts';
import { createIdbPersister } from '../../src/query/idb-persister.ts';
import { PersistedQueryClientProvider } from '../../src/query/PersistedQueryClientProvider.tsx';
import { useForgetOtherUsersQueries } from '../../src/query/useForgetOtherUsersQueries.ts';
import { OFFLINE_ERROR_CODES } from '../../src/errors.ts';

// Real IndexedDB, real localStorage and real React in real Chromium.

afterEach(() => {
  cleanup();
});

function uniqueStorageKey(name: string): string {
  return `provider-${name}-${crypto.randomUUID()}`;
}

/** Stores a cache under `persister` as a provider on an earlier page load would have left it. */
async function storeCache(persister: IdbPersister, fill: (source: QueryClient) => void): Promise<void> {
  const source = new QueryClient();
  fill(source);
  orThrow(await persister.persistClientNow({ timestamp: Date.now(), buster: '', clientState: dehydrate(source) }));
}

async function storedQueryKeys(persister: IdbPersister): Promise<unknown[] | undefined> {
  const stored = await persister.restoreClient();
  return stored?.clientState.queries.map(query => query.queryKey);
}

/** Shows `restored` once the stored cache is back in memory. */
function RestoredMarker() {
  return useIsRestoring() ? null : <p>restored</p>;
}

function Item({ queryFn }: { queryFn: () => Promise<string> }) {
  const { data = 'none' } = useQuery({ queryKey: ['item'], queryFn });
  return <p>{data}</p>;
}

describe('PersistedQueryClientProvider: restored data', () => {
  // Restored data keeps the time it was fetched. Within its staleTime it counted as fresh and never
  // refetched, so a reload just after a change showed the data from before it.
  it('refetches a query whose stored data was fetched before this page load', async () => {
    const persister = createIdbPersister({ storageKey: uniqueStorageKey('old') });
    await storeCache(persister, source => {
      source.setQueryData(['item'], 'stored', { updatedAt: performance.timeOrigin - 60_000 });
    });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60 * 60_000, retry: false } } });
    const queryFn = vi.fn(() => Promise.resolve('from the server'));

    render(
      <PersistedQueryClientProvider client={client} persister={persister}>
        <Item queryFn={queryFn} />
      </PersistedQueryClientProvider>,
    );

    expect(await screen.findByText('from the server')).toBeTruthy();
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it('leaves alone data this page load fetched', async () => {
    const persister = createIdbPersister({ storageKey: uniqueStorageKey('new') });
    await storeCache(persister, source => {
      source.setQueryData(['item'], 'fetched now', { updatedAt: Date.now() });
    });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60 * 60_000, retry: false } } });
    const queryFn = vi.fn(() => Promise.resolve('from the server'));

    render(
      <PersistedQueryClientProvider client={client} persister={persister}>
        <RestoredMarker />
        <Item queryFn={queryFn} />
      </PersistedQueryClientProvider>,
    );

    await screen.findByText('restored');
    expect(await screen.findByText('fetched now')).toBeTruthy();
    expect(client.getQueryState(['item'])?.isInvalidated).toBe(false);
    expect(queryFn).not.toHaveBeenCalled();
  });
});

describe('PersistedQueryClientProvider: writes after a mutation', () => {
  // The persister's own writes wait up to a second. A reload right after a change restored the old answer.
  it('stores the change a settled mutation made at once, with the provider buster and filter', async () => {
    const persister = createIdbPersister({ storageKey: uniqueStorageKey('mutation') });
    const client = new QueryClient();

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
      <PersistedQueryClientProvider
        client={client}
        persister={persister}
        buster="build-9"
        dehydrateOptions={{ shouldDehydrateQuery: query => query.queryKey[0] !== 'private' }}
      >
        <RestoredMarker />
        <Save />
      </PersistedQueryClientProvider>,
    );
    await screen.findByText('restored');
    screen.getByText('save').click();

    // Well before the throttled write, which waits a second after the one the mutation's start made.
    await vi.waitFor(
      async () => {
        const stored = await persister.restoreClient();
        expect(stored?.buster).toBe('build-9');
        expect(stored?.clientState.queries.map(query => [query.queryKey, query.state.data])).toEqual([
          [['item'], 'changed'],
        ]);
      },
      { timeout: 500, interval: 25 },
    );
  });
});

function Owner({ userId }: { userId: string | null | undefined }) {
  useForgetOtherUsersQueries(userId);
  return null;
}

describe('useForgetOtherUsersQueries', () => {
  async function renderWithStoredAnswer(options: { owner: string | null; userId: string | null | undefined }) {
    const storageKey = uniqueStorageKey('owner');
    if (options.owner !== null) localStorage.setItem(`${storageKey}-owner`, options.owner);
    const persister = createIdbPersister({ storageKey });
    await storeCache(persister, source => {
      source.setQueryData(['answer'], 'stored answer', { updatedAt: Date.now() });
    });
    const client = new QueryClient();
    render(
      <PersistedQueryClientProvider client={client} persister={persister}>
        <RestoredMarker />
        <Owner userId={options.userId} />
      </PersistedQueryClientProvider>,
    );
    await screen.findByText('restored');
    return { client, persister, owner: () => localStorage.getItem(`${storageKey}-owner`) };
  }

  // The hook runs only once the restore is done: before it, a late restore would bring the answers back.
  it("drops another user's answers from memory and storage when a new account signs in", async () => {
    const { client, persister, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: 'usr_b' });

    await vi.waitFor(() => expect(client.getQueryData(['answer'])).toBeUndefined());
    await vi.waitFor(async () => expect((await storedQueryKeys(persister)) ?? []).not.toContainEqual(['answer']));
    expect(owner()).toBe('usr_b');
  });

  it("drops the last user's answers on sign-out", async () => {
    const { client, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: null });

    await vi.waitFor(() => expect(client.getQueryData(['answer'])).toBeUndefined());
    expect(owner()).toBe('');
  });

  it('keeps the answers for the same user', async () => {
    const { client, persister, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: 'usr_a' });

    expect(client.getQueryData(['answer'])).toBe('stored answer');
    expect(await storedQueryKeys(persister)).toEqual([['answer']]);
    expect(owner()).toBe('usr_a');
  });

  it('keeps a cache filled while signed out: it holds only public answers', async () => {
    const { client, persister, owner } = await renderWithStoredAnswer({ owner: '', userId: 'usr_a' });

    await vi.waitFor(() => expect(owner()).toBe('usr_a'));
    expect(client.getQueryData(['answer'])).toBe('stored answer');
    expect(await storedQueryKeys(persister)).toEqual([['answer']]);
  });

  it('drops the stored copy of a cache with no recorded owner, and keeps the page in memory', async () => {
    const { client, persister, owner } = await renderWithStoredAnswer({ owner: null, userId: 'usr_a' });

    await vi.waitFor(async () => expect(await storedQueryKeys(persister)).toBeUndefined());
    expect(client.getQueryData(['answer'])).toBe('stored answer');
    expect(owner()).toBe('usr_a');
  });

  it('changes nothing while nobody knows who is signed in', async () => {
    const { client, persister, owner } = await renderWithStoredAnswer({ owner: 'usr_a', userId: undefined });

    expect(client.getQueryData(['answer'])).toBe('stored answer');
    expect(await storedQueryKeys(persister)).toEqual([['answer']]);
    expect(owner()).toBe('usr_a');
  });

  it('throws without a PersistedQueryClientProvider above it', () => {
    const client = new QueryClient();
    vi.spyOn(console, 'error').mockImplementation(() => null);
    expect(() =>
      render(
        <QueryClientProvider client={client}>
          <Owner userId="usr_a" />
        </QueryClientProvider>,
      ),
    ).toThrow('useForgetOtherUsersQueries needs a PersistedQueryClientProvider or an offline runtime Provider above it');
    expect(() =>
      render(
        <QueryClientProvider client={client}>
          <Owner userId="usr_a" />
        </QueryClientProvider>,
      ),
    ).toThrow(expect.objectContaining({ code: OFFLINE_ERROR_CODES.persisterProviderMissing }));
  });
});
