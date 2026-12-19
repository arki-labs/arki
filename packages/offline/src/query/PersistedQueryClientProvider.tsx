import type { ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client';
import { createContext, useEffect } from 'react';

import { isFailure } from '@arki/failure';
import { getLogger } from '@arki/log';

import type { IdbPersister } from './idb-persister.js';
import { saveQueryCacheNow } from './save-now.js';

/** Enable with `DEBUG=arki:offline:query`. */
const log = getLogger('arki:offline:query');

/**
 * The `dehydrateOptions` type sourced from `PersistQueryClientProvider`'s OWN
 * props, not from `@tanstack/react-query`. `query-persist-client-core` bundles a
 * distinct copy of `@tanstack/query-core`, so a `DehydrateOptions` imported from
 * react-query is nominally incompatible (TS2322) even though it's structurally
 * identical. Indexed access pins the exact query-core instance the persister uses.
 */
type PersistDehydrateOptions = NonNullable<PersistQueryClientProviderProps['persistOptions']>['dehydrateOptions'];

export type PersistedQueryClientProviderProps = {
  /** The QueryClient instance created by `createPersistedQueryClient`. */
  client: QueryClient;
  /** The IndexedDB persister, from `createIdbPersister` or `createPersistedQueryClient`. */
  persister: IdbPersister;
  /**
   * Maximum age of the persisted cache in milliseconds. Caches older than
   * this will be discarded on restore.
   * @default 86_400_000 (24 hours)
   */
  maxAge?: number;
  /**
   * A buster string that, when changed, invalidates any previously persisted
   * cache.
   */
  buster?: string;
  /**
   * Controls which queries are written to the PERSISTENT store, independent of
   * the QueryClient's SSR `dehydrate` default. Forward a `{ shouldDehydrateQuery }`
   * here to persist offline-relevant queries WITHOUT pulling them into the SSR
   * payload. This decoupling matters because SSR dehydration and offline
   * persistence both flow through the same `dehydrate()`: an app whose
   * client-level `shouldDehydrateQuery` is a restrictive allow-list (tuned for
   * SSR serialization safety) would otherwise silently persist nothing — the
   * offline cache stays empty. Omit to fall back to the client default.
   * Pass a stable value (a module constant): a new value resubscribes the writes.
   */
  dehydrateOptions?: PersistDehydrateOptions;
  children: ReactNode;
};

/** The persister of the nearest `PersistedQueryClientProvider`, for `useForgetOtherUsersQueries`. */
export const PersisterContext = createContext<IdbPersister | null>(null);

/**
 * `PersistQueryClientProvider` for a `client` + IndexedDB `persister` pair (from
 * `createPersistedQueryClient`), with `maxAge`, `buster` and `dehydrateOptions` forwarded into
 * `persistOptions`. Once the stored cache is restored it also:
 *
 * - Marks as stale every query fetched before this page load. Restored data keeps the time it was
 *   fetched, so for its `staleTime` it would count as fresh and a reload just after a change would
 *   show the data from before it. The restored copy still shows at once (and offline) until the
 *   server's answer replaces it. Data this page load fetched (a server render's included) is left alone.
 * - Writes the cache at once each time a mutation settles (after its own callbacks and the
 *   invalidations in them), with this provider's buster and `dehydrateOptions`. The persister's own
 *   writes wait up to a second, so a reload right after a change would restore the old answer. A
 *   refused write is logged at `warn`; the next throttled write tries again.
 *
 * Under it, `useForgetOtherUsersQueries` keeps one user's saved answers from the next user.
 *
 * @example
 * ```tsx
 * const { queryClient, persister } = createPersistedQueryClient();
 *
 * <PersistedQueryClientProvider client={queryClient} persister={persister}>
 *   <App />
 * </PersistedQueryClientProvider>
 * ```
 */
export function PersistedQueryClientProvider({
  client,
  persister,
  maxAge,
  buster,
  dehydrateOptions,
  children,
}: PersistedQueryClientProviderProps): React.JSX.Element {
  return (
    <PersistQueryClientProvider client={client} persistOptions={{ persister, maxAge, buster, dehydrateOptions }}>
      <PersisterContext.Provider value={persister}>
        <AfterRestore persister={persister} buster={buster} dehydrateOptions={dehydrateOptions} />
        {children}
      </PersisterContext.Provider>
    </PersistQueryClientProvider>
  );
}

function AfterRestore({
  persister,
  buster,
  dehydrateOptions,
}: {
  persister: IdbPersister;
  buster: string | undefined;
  dehydrateOptions: PersistDehydrateOptions;
}): null {
  const isRestoring = useIsRestoring();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (isRestoring) return;
    const pageLoadedAt = performance.timeOrigin;
    void queryClient.invalidateQueries({
      predicate: query => query.state.dataUpdatedAt > 0 && query.state.dataUpdatedAt < pageLoadedAt,
    });
  }, [isRestoring, queryClient]);

  useEffect(() => {
    // A write before the restore is done would save a partial cache over the stored one.
    if (isRestoring) return;
    return queryClient.getMutationCache().subscribe(event => {
      if (event.type !== 'updated') return;
      if (event.action.type !== 'success' && event.action.type !== 'error') return;
      void saveQueryCacheNow({ queryClient, persister, buster, dehydrateOptions }).then(written => {
        if (isFailure(written)) log.warn('Could not save the query cache after a mutation: {failure}', { failure: written });
      });
    });
  }, [isRestoring, queryClient, persister, buster, dehydrateOptions]);

  return null;
}
