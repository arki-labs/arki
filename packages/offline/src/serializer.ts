/**
 * The one serializer format for everything this package writes: the persisted query cache, the
 * mutation queues, and the server render's query hand-off.
 *
 * Plain JSON would turn `Date`, `Map`, `BigInt` and the `@arki/date` Temporal
 * values the oRPC wire carries into strings or objects, and a restored cache
 * would then hand components values of the wrong type until each query
 * refetched. A private SuperJSON instance keeps them typed, and does not depend
 * on an app registering types on the shared SuperJSON singleton.
 *
 * The Temporal codecs bring `temporal-polyfill` (about 56 KB) with them. IndexedDB is async, so
 * its paths load them with `loadOfflineSerializer()`: the polyfill is a separate chunk fetched
 * while the page starts, not part of every page's entry script.
 */
import SuperJSON from 'superjson';

import type { registerTemporalTypes } from '@arki/date/orpc';

/** Builds the serializer from the Temporal codecs, so every path writes the same format. */
export function buildOfflineSerializer(register: typeof registerTemporalTypes): SuperJSON {
  const serializer = new SuperJSON();
  register(serializer);
  return serializer;
}

let loadingSerializer: Promise<SuperJSON> | undefined;

/**
 * The IndexedDB serializer, built once, after the Temporal codecs load. A failed load (the chunk
 * did not arrive) is forgotten, so the next read or write tries again instead of failing forever.
 */
export function loadOfflineSerializer(): Promise<SuperJSON> {
  loadingSerializer ??= import('@arki/date/orpc').then(
    ({ registerTemporalTypes }) => buildOfflineSerializer(registerTemporalTypes),
    (error: unknown) => {
      loadingSerializer = undefined;
      throw error;
    },
  );
  return loadingSerializer;
}
