import type { DehydratedState, QueryClient } from '@tanstack/react-query';
import { dehydrate, hydrate } from '@tanstack/react-query';
import { z } from 'zod';

import { registerTemporalTypes } from '@arki/date/orpc';
import { isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import { buildOfflineSerializer } from '../serializer.js';

/**
 * The hand-off runs synchronously (the router renders right after it), so it loads the Temporal
 * codecs with this module, in the IndexedDB format. An app that never imports these functions does
 * not bundle them.
 */
let handOffSerializer: ReturnType<typeof buildOfflineSerializer> | undefined;
function serverQueriesSerializer() {
  handOffSerializer ??= buildOfflineSerializer(registerTemporalTypes);
  return handOffSerializer;
}

/**
 * The query cache as a server render hands it over. TanStack owns the type, so the schema checks the
 * structure `hydrate` walks (as the IndexedDB copy's schema does in `idb-persister.ts`).
 */
const serverQueriesSchema = z.custom<DehydratedState>(
  value =>
    z
      .object({
        mutations: z.array(z.looseObject({})),
        queries: z.array(
          z.looseObject({ queryHash: z.string(), queryKey: z.array(z.unknown()), state: z.looseObject({}) }),
        ),
      })
      .safeParse(value).success,
);

/**
 * The successful queries a server render loaded, as text for the router to ship with the HTML, or
 * `null` when there are none. Text, because the router serializes only values whose type it can prove
 * serializable (query data is `unknown` to it), and because the offline serializer keeps Temporal
 * values and dates exactly as the IndexedDB copy does.
 *
 * @example
 * dehydrate: () => ({ queries: serializeServerQueries(requestQueryClient) }),
 */
export function serializeServerQueries(client: QueryClient): string | null {
  // Settled queries only: a pending one would ship a promise the browser cannot resume.
  const state = dehydrate(client, {
    shouldDehydrateQuery: query => query.state.status === 'success',
    // The offline serializer below encodes the values; a client-level `serializeData` (IndexedDB's
    // SuperJSON, say) would encode them twice.
    serializeData: data => data,
  });
  return state.queries.length > 0 ? serverQueriesSerializer().stringify(state) : null;
}

/**
 * Puts the queries a server render loaded into the browser's client before the first render reads
 * them. TanStack's `hydrate` keeps whichever copy is newer, so a stored copy restored from IndexedDB
 * never replaces the server's, in either order.
 *
 * Text that is not this format is a bug (a page from another version, a broken payload): it returns
 * the `parse` failure instead of filling the cache with it.
 *
 * @example
 * hydrate: ({ queries }) => queries && hydrateServerQueries(offline.queryClient, queries),
 */
export function hydrateServerQueries(client: QueryClient, text: string) {
  const state = parse(serverQueriesSchema, serverQueriesSerializer().parse(text));
  // The serializer already rebuilt the values; skip a client-level `deserializeData` (IndexedDB's).
  if (!isFailure(state)) hydrate(client, state, { defaultOptions: { deserializeData: data => data } });
  return state;
}
