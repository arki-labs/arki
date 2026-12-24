import type { ReactNode } from 'react';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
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
export type PersistDehydrateOptions = NonNullable<PersistQueryClientProviderProps['persistOptions']>['dehydrateOptions'];

/** The persister of the nearest persisted cache provider, for `useForgetOtherUsersQueries`. */
export const PersisterContext = createContext<IdbPersister | null>(null);

/**
 * What every persisted cache provider renders inside its `QueryClientProvider` and `IsRestoringProvider`:
 * `PersistedQueryClientProvider` from `./query` and the browser `Provider` of `createOfflineRuntime`
 * from `./preset`. It gives `useForgetOtherUsersQueries` the persister, and once the restore is done:
 *
 * - Marks as stale every query fetched before this page load. Restored data keeps the time it was
 *   fetched, so for its `staleTime` it would count as fresh and a reload just after a change would
 *   show the data from before it. Data this page load fetched (a server render's included) is left alone.
 * - Writes the cache at once each time a mutation settles (after its own callbacks and the
 *   invalidations in them), with the provider's buster and `dehydrateOptions`. A refused write is
 *   logged at `warn`; the next throttled write tries again.
 */
export function PersistedCacheScope({
  persister,
  buster,
  dehydrateOptions,
  children,
}: {
  persister: IdbPersister;
  buster: string | undefined;
  dehydrateOptions: PersistDehydrateOptions;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <PersisterContext.Provider value={persister}>
      <AfterRestore persister={persister} buster={buster} dehydrateOptions={dehydrateOptions} />
      {children}
    </PersisterContext.Provider>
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
