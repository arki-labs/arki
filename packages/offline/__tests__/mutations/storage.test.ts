import { orThrow } from '@arki/failure';
import { queuedMutationId, mutationIdempotencyKey } from '../../src/mutations/identity.ts';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { clear, get, set } from 'idb-keyval';
import type { QueuedMutation } from '../../src/mutations/queue.ts';

// Real IndexedDB in real Chromium. `spy: true` keeps every call real; a test that needs IndexedDB to
// fail makes one call fail with `mockRejectedValueOnce`.
vi.mock('idb-keyval', { spy: true });

const { createQueueStorage } = await import('../../src/mutations/storage.ts');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMutation(overrides?: Partial<QueuedMutation>): QueuedMutation {
  return {
    id: queuedMutationId.schema.parse('test-id-1'),
    idempotencyKey: mutationIdempotencyKey.schema.parse('test-id-1'),
    procedurePath: ['todos', 'create'],
    input: { title: 'Buy milk' },
    actorId: 'usr_alice',
    enqueuedAt: 1_700_000_000_000,
    attempts: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('QueueStorage', () => {
  beforeEach(async () => {
    await clear();
    vi.clearAllMocks();
  });

  it('read() returns an empty array when nothing has been stored', async () => {
    const storage = createQueueStorage('test-queue');
    const result = orThrow(await storage.read());
    expect(result).toEqual([]);
  });

  it('write() then read() round-trips an array of mutations', async () => {
    const storage = createQueueStorage('test-queue');
    const mutation = makeMutation();
    orThrow(await storage.write([mutation]));

    const result = orThrow(await storage.read());
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('test-id-1');
    expect(result[0]?.procedurePath).toEqual(['todos', 'create']);
    expect(result[0]?.input).toEqual({ title: 'Buy milk' });
  });

  it('preserves Date objects through superjson serialization', async () => {
    const storage = createQueueStorage('test-dates');
    const dateInput = { createdAt: new Date('2024-01-15T10:00:00.000Z'), title: 'Task' };
    const mutation = makeMutation({ input: dateInput });
    orThrow(await storage.write([mutation]));

    const result = orThrow(await storage.read());
    const restoredInput = result[0]?.input as typeof dateInput;
    expect(restoredInput.createdAt).toBeInstanceOf(Date);
    expect(restoredInput.createdAt.toISOString()).toBe('2024-01-15T10:00:00.000Z');
  });

  // A mutation queued offline is replayed later through oRPC. Its input must
  // still be a Temporal value then, or the procedure's input schema rejects it.
  it('preserves Temporal values in queued mutation input', async () => {
    const { Temporal } = await import('@arki/date/types');
    const storage = createQueueStorage('test-temporal');
    const dueAt = Temporal.Instant.from('2026-10-13T06:00:00Z');
    orThrow(await storage.write([makeMutation({ input: { dueAt } })]));

    const result = orThrow(await storage.read());
    const restored = (result[0]?.input as { dueAt: unknown }).dueAt;
    expect(restored).toBeInstanceOf(Temporal.Instant);
    expect((restored as typeof dueAt).equals(dueAt)).toBe(true);
  });

  it('preserves enqueuedAt timestamp exactly', async () => {
    const storage = createQueueStorage('test-timestamps');
    const mutation = makeMutation({ enqueuedAt: 1_700_000_123_456 });
    orThrow(await storage.write([mutation]));

    const result = orThrow(await storage.read());
    expect(result[0]?.enqueuedAt).toBe(1_700_000_123_456);
  });

  it('clear() removes the stored data so subsequent reads return []', async () => {
    const storage = createQueueStorage('test-clear');
    orThrow(await storage.write([makeMutation()]));
    expect(await get('test-clear')).toBeDefined();

    orThrow(await storage.clear());
    expect(await get('test-clear')).toBeUndefined();

    const result = orThrow(await storage.read());
    expect(result).toEqual([]);
  });

  it('preserves FIFO ordering across multiple mutations', async () => {
    const storage = createQueueStorage('test-fifo');
    const m1 = makeMutation({ id: queuedMutationId.schema.parse('id-1'), idempotencyKey: mutationIdempotencyKey.schema.parse('id-1'), enqueuedAt: 1 });
    const m2 = makeMutation({ id: queuedMutationId.schema.parse('id-2'), idempotencyKey: mutationIdempotencyKey.schema.parse('id-2'), enqueuedAt: 2 });
    const m3 = makeMutation({ id: queuedMutationId.schema.parse('id-3'), idempotencyKey: mutationIdempotencyKey.schema.parse('id-3'), enqueuedAt: 3 });
    orThrow(await storage.write([m1, m2, m3]));

    const result = orThrow(await storage.read());
    expect(result.map((m) => m.id)).toEqual(['id-1', 'id-2', 'id-3']);
  });

  it('isolates data between different storageKeys', async () => {
    const storageA = createQueueStorage('queue-a');
    const storageB = createQueueStorage('queue-b');

    orThrow(await storageA.write([makeMutation({ id: queuedMutationId.schema.parse('a-1'), idempotencyKey: mutationIdempotencyKey.schema.parse('a-1') })]));
    orThrow(await storageB.write([makeMutation({ id: queuedMutationId.schema.parse('b-1'), idempotencyKey: mutationIdempotencyKey.schema.parse('b-1') })]));

    const resultA = orThrow(await storageA.read());
    const resultB = orThrow(await storageB.read());

    expect(resultA[0]?.id).toBe('a-1');
    expect(resultB[0]?.id).toBe('b-1');
  });

  it('update() keeps every change when two tabs change the queue at the same moment', async () => {
    // Two storages on one key are what two tabs are: each reads, changes and writes the same entry.
    const tabA = createQueueStorage('two-tabs');
    const tabB = createQueueStorage('two-tabs');
    const ids = Array.from({ length: 20 }, (_, index) => `entry-${String(index)}`);

    const outcomes = await Promise.all(
      ids.map((id, index) =>
        (index % 2 === 0 ? tabA : tabB).update(current => [
          ...current,
          makeMutation({ id: queuedMutationId.schema.parse(id), idempotencyKey: mutationIdempotencyKey.schema.parse(id) }),
        ]),
      ),
    );

    expect(outcomes.every(outcome => outcome === undefined)).toBe(true);
    const stored = orThrow(await tabA.read());
    expect(stored.map(entry => entry.id).toSorted()).toEqual(ids.toSorted());
  });

  it('update() leaves bytes it cannot read exactly as they are', async () => {
    const storage = createQueueStorage('update-corrupt');
    await set('update-corrupt', 'not-valid-superjson!!!');

    const { QueueStorageCorrupt } = await import('../../src/mutations/failures.ts');
    expect(QueueStorageCorrupt.is(await storage.update(current => [...current, makeMutation()]))).toBe(true);
    expect(await get('update-corrupt')).toBe('not-valid-superjson!!!');
  });

  it('rejects corrupt data without deleting its bytes', async () => {
    const storage = createQueueStorage('test-corrupt');
    // Manually inject corrupted data
    await set('test-corrupt', 'not-valid-superjson!!!');

    const { QueueStorageCorrupt } = await import('../../src/mutations/failures.ts');
    expect(QueueStorageCorrupt.is(await storage.read())).toBe(true);
    expect(await get('test-corrupt')).toBe('not-valid-superjson!!!');
  });
});

it('returns canonical operational failures for read, write and clear without rejecting', async () => {
  const idb = await import('idb-keyval');
  const { QueueStorageUnavailable, QueuePersistenceUnconfirmed } = await import('../../src/mutations/failures.ts');
  const storage = createQueueStorage('operational-failures');
  vi.mocked(idb.get).mockRejectedValueOnce(new Error('read denied'));
  expect(QueueStorageUnavailable.is(await storage.read())).toBe(true);
  vi.mocked(idb.set).mockRejectedValueOnce(new Error('write acknowledgement lost'));
  expect(QueuePersistenceUnconfirmed.is(await storage.write([makeMutation()]))).toBe(true);
  vi.mocked(idb.del).mockRejectedValueOnce(new Error('delete acknowledgement lost'));
  expect(QueuePersistenceUnconfirmed.is(await storage.clear())).toBe(true);
});

it('returns QueueEncodingFailure and writes nothing when an entry fails the stored schema', async () => {
  const { QueueEncodingFailure } = await import('../../src/mutations/failures.ts');
  const storage = createQueueStorage('encoding-failure');
  const outcome = await storage.write([makeMutation({ enqueuedAt: Number.NaN })]);
  expect(QueueEncodingFailure.is(outcome)).toBe(true);
  expect(await get('encoding-failure')).toBeUndefined();
});
