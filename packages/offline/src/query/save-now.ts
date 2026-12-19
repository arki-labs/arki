import type { PersistedQueryClientSaveOptions } from '@tanstack/query-persist-client-core';
import { persistQueryClientSave } from '@tanstack/query-persist-client-core';

import type { QueryCachePersistFailed } from './failures.js';
import type { IdbPersister } from './idb-persister.js';

/** What a write of the whole cache needs: the client, the persister, and the provider's own buster and filter. */
export type SaveQueryCacheNowOptions = Omit<PersistedQueryClientSaveOptions, 'persister'> & { persister: IdbPersister };

/**
 * Writes the whole cache to IndexedDB now, in the shape a restore checks (same buster, same dehydrate
 * filter), and resolves when it is stored. The persister's own writes are throttled to one a second.
 */
export async function saveQueryCacheNow(
  options: SaveQueryCacheNowOptions,
): Promise<void | ReturnType<typeof QueryCachePersistFailed>> {
  const { persister } = options;
  let outcome: ReturnType<typeof QueryCachePersistFailed> | undefined;
  await persistQueryClientSave({
    ...options,
    persister: {
      ...persister,
      persistClient: async client => {
        const written = await persister.persistClientNow(client);
        if (written !== undefined) outcome = written;
      },
    },
  });
  return outcome;
}
