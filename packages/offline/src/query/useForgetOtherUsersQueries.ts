import type { QueryClient } from '@tanstack/react-query';
import { isServer, useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useContext, useEffect } from 'react';

import { OFFLINE_ERROR_CODES, OfflineError } from '../errors.js';
import type { IdbPersister } from './idb-persister.js';
import { PersisterContext } from './PersistedCacheScope.js';

/** The localStorage key that holds whose answers the cache under `storageKey` holds: a user id, or '' for signed out. */
function ownerKey(persister: IdbPersister): string {
  return `${persister.storageKey}-owner`;
}

function readOwner(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // No localStorage (private mode, a blocked origin): treated as no recorded owner.
    return null;
  }
}

function writeOwner(key: string, owner: string): void {
  try {
    localStorage.setItem(key, owner);
  } catch {
    // No localStorage: the next change finds no owner and drops the stored copy again.
  }
}

function forgetOtherUsersQueries(persister: IdbPersister, queryClient: QueryClient, userId: string | null): void {
  const key = ownerKey(persister);
  const owner = readOwner(key);
  const user = userId ?? '';
  // The same user: nothing changes.
  if (owner === user) return;
  writeOwner(key, user);
  // Filled while signed out: only public answers, so it stays.
  if (owner === '') return;
  // Another user's answers leave memory first, so every later write holds the new session's answers.
  // Active queries fetch again for the new session. With no recorded owner (a cache saved before the
  // record existed, or no localStorage) the page in memory stays; only the stored copy goes.
  if (owner !== null) void queryClient.resetQueries();
  void persister.removeClient();
}

/**
 * Keeps one user's saved answers away from the next user on the same browser. Pass who is signed in:
 * a user id, `null` once signed out, `undefined` while nobody knows yet (nothing changes then).
 *
 * The cache records its owner in localStorage under `<storageKey>-owner`. When the user changes, once
 * the stored cache has finished restoring (or a late restore would bring the last user's answers back):
 *
 * - The same user: nothing changes.
 * - The cache was filled while signed out: it holds only public answers, so it stays.
 * - Another user, or a sign-out: their answers leave memory (active queries fetch again) and IndexedDB.
 * - No owner was recorded: the stored copy is dropped; the page in memory stays.
 *
 * Use it under `PersistedQueryClientProvider` or the `Provider` of `createOfflineRuntime` from
 * `@arki/offline/preset`. In the browser it throws without one. A server render has no stored cache
 * and runs no effects, so there it does nothing.
 *
 * @example
 * ```tsx
 * function CacheOwner({ userId }: { userId: string | null | undefined }) {
 *   useForgetOtherUsersQueries(userId);
 *   return null;
 * }
 * ```
 */
export function useForgetOtherUsersQueries(userId: string | null | undefined): void {
  const persister = useContext(PersisterContext);
  // A server render has no persister (the offline runtime's server Provider is not persisted) and runs no effects.
  if (persister === null && !isServer) {
    throw new OfflineError(
      OFFLINE_ERROR_CODES.persisterProviderMissing,
      'useForgetOtherUsersQueries needs a PersistedQueryClientProvider or an offline runtime Provider above it',
      'Call the hook under PersistedQueryClientProvider or the offline runtime Provider.',
    );
  }
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  useEffect(() => {
    if (persister !== null && userId !== undefined && !isRestoring) forgetOtherUsersQueries(persister, queryClient, userId);
  }, [persister, queryClient, userId, isRestoring]);
}
