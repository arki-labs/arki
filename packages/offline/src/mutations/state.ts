import { get, set, update } from 'idb-keyval';
import type { z } from '@arki/contracts';
import { attempt, isFailure } from '@arki/failure';
import type SuperJSON from 'superjson';

import { QueueStorageCorrupt, QueueStorageUnavailable, QueuePersistenceUnconfirmed, QueueEncodingFailure } from './failures.js';
import type { QueueStorageFailure } from './failures.js';
import { observeQueue } from './telemetry.js';
import { loadOfflineSerializer } from '../serializer.js';

// Internal: the storage and the dead-letter store read and write through these. They live apart from
// `storage.ts` so `./mutations` names no Zod type (`TYPES_E001`).

/** The serializer, or storage-unavailable when its codecs could not load (the chunk did not arrive). */
function loadSerializer() {
  return attempt(loadOfflineSerializer, cause => QueueStorageUnavailable({ cause }));
}

/** Turns the stored text back into a value: the empty value when nothing is stored, a failure when the bytes are not this format. */
function decodeOfflineState<Schema extends z.ZodType>(
  serializer: SuperJSON,
  raw: unknown,
  schema: Schema,
  empty: z.output<Schema>,
): { readonly value: z.output<Schema> } | { readonly failure: QueueStorageFailure } {
  if (raw === undefined) return { value: empty };
  try {
    if (typeof raw !== 'string') return { failure: QueueStorageCorrupt() };
    const parsed: unknown = serializer.parse(raw);
    const result = schema.safeParse(parsed);
    return result.success ? { value: result.data } : { failure: QueueStorageCorrupt({ cause: result.error }) };
  } catch (error) { return { failure: QueueStorageCorrupt({ cause: error }) }; }
}

/** Persistence decode boundary shared by the queue and dead-letter store. */
export async function readOfflineState<Schema extends z.ZodType>(storageKey: string, schema: Schema, empty: z.output<Schema>): Promise<z.output<Schema> | QueueStorageFailure> {
  return observeQueue('offline.storage.read', async () => {
    const serializer = await loadSerializer();
    if (isFailure(serializer)) return serializer;
    let raw: unknown;
    try { raw = await get<unknown>(storageKey); }
    catch (error) { return QueueStorageUnavailable({ cause: error }); }
    const decoded = decodeOfflineState(serializer, raw, schema, empty);
    return 'failure' in decoded ? decoded.failure : decoded.value;
  });
}

/**
 * Reads, changes and writes the stored value in ONE IndexedDB transaction. Two tabs that change the
 * queue at the same moment then both keep their change; a separate read and write would let the later
 * write drop the other tab's entry. Stored bytes that do not decode are left exactly as they are.
 */
export async function updateOfflineState<Schema extends z.ZodType>(
  storageKey: string,
  schema: Schema,
  empty: z.output<Schema>,
  change: (current: z.output<Schema>) => z.output<Schema>,
): Promise<void | QueueStorageFailure> {
  return observeQueue('offline.storage.update', async () => {
    // The updater runs inside the transaction and must stay synchronous; it reports here.
    const outcome: { failure?: QueueStorageFailure } = {};
    // No IndexedDB at all (React Native, a server render): nothing was written, as a read reports.
    if (typeof indexedDB === 'undefined') return QueueStorageUnavailable();
    const serializer = await loadSerializer();
    if (isFailure(serializer)) return serializer;
    try {
      await update<unknown>(storageKey, raw => {
        const current = decodeOfflineState(serializer, raw, schema, empty);
        if ('failure' in current) {
          outcome.failure = current.failure;
          return raw;
        }
        const next = schema.safeParse(change(current.value));
        if (!next.success) {
          outcome.failure = QueueEncodingFailure({ cause: next.error });
          return raw;
        }
        try { return serializer.stringify(next.data); }
        catch (error) {
          outcome.failure = QueueEncodingFailure({ cause: error });
          return raw;
        }
      });
    } catch (error) { return QueuePersistenceUnconfirmed({ cause: error }); }
    return outcome.failure;
  });
}

export async function writeOfflineState(storageKey: string, value: unknown, schema: z.ZodType): Promise<void | QueueStorageFailure> {
  return observeQueue('offline.storage.write', async () => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) return QueueEncodingFailure({ cause: parsed.error });
    const serializer = await loadSerializer();
    if (isFailure(serializer)) return serializer;
    let encoded: string;
    try { encoded = serializer.stringify(parsed.data); }
    catch (error) { return QueueEncodingFailure({ cause: error }); }
    try { await set(storageKey, encoded); }
    catch (error) { return QueuePersistenceUnconfirmed({ cause: error }); }
    return;
  });
}
