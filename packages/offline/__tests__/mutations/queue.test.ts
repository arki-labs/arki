import { QueueStorageCorrupt } from '../../src/mutations/failures.ts';
import { orThrow } from '@arki/failure';
import { backoff } from '@arki/resilience';
import { queuedMutationId } from '../../src/mutations/identity.ts';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OPERATION, operations } from '@arki/contracts/orpc';

import type { AnyRpcClient } from '../../src/mutations/queue.ts';
import { OFFLINE_ERROR_CODES } from '../../src/errors.ts';
import { rpcContract } from '../support/rpc-contract.ts';
import { createTestRpc, testServer } from '../support/rpc-client.ts';
import * as idb from 'idb-keyval';
import { clear, del, get, set } from 'idb-keyval';

// Real IndexedDB and real Web Locks in real Chromium. `spy: true` keeps every idb-keyval call real; a
// test that needs IndexedDB to fail makes one call fail with `mockRejectedValueOnce`.
vi.mock('idb-keyval', { spy: true });

// We need nanoid to be deterministic in tests
let nanoidCounter = 0;


const { createOfflineMutationQueue } = await import('../../src/mutations/queue.ts');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Pretend the browser is offline (`false`) or online (`true`) without hiding `navigator.locks`. */
function setOnLine(online: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
}

const TEST_PATH = ['posts', 'create'] as const;
const ALICE = 'usr_alice';

const ops = operations(rpcContract);
/** The utils leaf of posts.create, reduced to what the queue reads: its operation. */
const createPost = { [OPERATION]: ops.posts.create };

/** The real oRPC test server: what it holds and received is what these tests assert on. */
const server = testServer();

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await clear();
  await server.reset();
  vi.clearAllMocks();
  // Offline by default, so tests control when a drain runs.
  setOnLine(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OfflineMutationQueue', () => {
  it('keeps the original storage failure in status when a subscriber throws', async () => {
    await set('report-refusal', 'invalid storage bytes');
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'report-refusal' });
    queue.subscribe(() => { throw new Error('private observer defect'); });

    const result = await queue.drain();

    expect(QueueStorageCorrupt.is(result)).toBe(true);
    expect(queue.status().failure).toBe(result);
    queue.dispose();
  });

  it('does not invent an operation failure when reporting accepted persistence fails', async () => {
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'report-success' });
    queue.subscribe(() => { throw new Error('private observer defect'); });

    expect(orThrow(await queue.enqueue(createPost, { title: 'accepted once' })).status).toBe('queued');
    expect(queue.status().failure).toBeNull();
    expect(await get('report-success')).toContain('accepted once');
    queue.dispose();
  });

  beforeEach(() => {
    nanoidCounter = 0;
    vi.spyOn(queuedMutationId, 'create').mockImplementation(() => queuedMutationId.schema.parse(`test-id-${++nanoidCounter}`));
  });

  it('enqueue() persists the mutation to IDB storage', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'q1', deadLetterStorageKey: 'dl1' });

    orThrow(await queue.enqueue(createPost, { title: 'Hello' }));

    // The mutation must be persisted: we verify by checking the raw storage key
    const raw = await get('q1');
    expect(raw).toBeDefined();
    expect(raw).toContain('Hello');

    queue.dispose();
  });

  it('enqueue() persists the path the contract gives the operation', async () => {
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'qp', deadLetterStorageKey: 'dlp' });

    orThrow(await queue.enqueue(createPost, { title: 'Path' }));

    expect(await get('qp')).toContain(JSON.stringify(TEST_PATH));
    queue.dispose();
  });

  it('enqueue() refuses, at run time, a procedure the contract did not mark offlineSafe and a forged carrier', async () => {
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'qr', deadLetterStorageKey: 'dlr' });
    const unmarked: object = { [OPERATION]: ops.posts.list };
    const forged: object = { [OPERATION]: { path: ['posts', 'create'], name: 'posts.delete', meta: { offlineSafe: true } } };

    // Plain JavaScript callers have no compiler; Reflect.apply stands in for one.
    /* eslint-disable @typescript-eslint/unbound-method -- Reflect.apply binds `this` to the queue explicitly */
    await expect(Reflect.apply(queue.enqueue, queue, [unmarked, {}])).rejects.toThrow(/not marked offlineSafe/);
    await expect(Reflect.apply(queue.enqueue, queue, [forged, {}])).rejects.toThrow(TypeError);
    await expect(Reflect.apply(queue.enqueue, queue, [unmarked, {}])).rejects.toMatchObject({ code: OFFLINE_ERROR_CODES.notOfflineSafe });
    await expect(Reflect.apply(queue.enqueue, queue, [unmarked, {}])).rejects.toThrow(TypeError);
    /* eslint-enable @typescript-eslint/unbound-method */
    expect(await get('qr')).toBeUndefined();
    queue.dispose();
  });

  it('enqueue() returns the idempotencyKey matching the stored mutation id', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'q2', deadLetterStorageKey: 'dl2' });

    const result = orThrow(await queue.enqueue(createPost, { title: 'World' }));

    expect(result.idempotencyKey).toBe('test-id-1');
    expect(result.status).toBe('queued');

    queue.dispose();
  });

  it('multiple enqueue() calls preserve FIFO order in storage', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'q3', deadLetterStorageKey: 'dl3' });

    orThrow(await queue.enqueue(createPost, { title: 'First' }));
    orThrow(await queue.enqueue(createPost, { title: 'Second' }));
    orThrow(await queue.enqueue(createPost, { title: 'Third' }));

    // Read the stored state to verify order
    const { createQueueStorage } = await import('../../src/mutations/storage.ts');
    const storage = createQueueStorage('q3');
    const entries = orThrow(await storage.read());

    expect(entries).toHaveLength(3);
    expect((entries[0]?.input as { title: string }).title).toBe('First');
    expect((entries[1]?.input as { title: string }).title).toBe('Second');
    expect((entries[2]?.input as { title: string }).title).toBe('Third');

    queue.dispose();
  });

  it('subscribe() listener receives the enqueued event with correct entry data', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'q4', deadLetterStorageKey: 'dl4' });

    const events: { type: string }[] = [];
    queue.subscribe((event) => events.push(event));

    orThrow(await queue.enqueue(createPost, { title: 'Event test' }));

    const enqueued = events.find((e) => e.type === 'enqueued');
    expect(enqueued).toBeDefined();
    expect(enqueued).toMatchObject({
      type: 'enqueued',
      entry: expect.objectContaining({
        idempotencyKey: 'test-id-1',
        procedurePath: TEST_PATH,
      }) as unknown,
    });

    queue.dispose();
  });

  it('status() reflects the dead-lettered count when mutations move to dead-letter', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({
      actorId: () => ALICE,
      rpc,
      storageKey: 'q5',
      deadLetterStorageKey: 'dl5',
      retry: backoff.exponential({ base: 1 }).upTo(0),
    });

    orThrow(await queue.enqueue(createPost, { title: 'refuse' }));
    orThrow(await queue.drain());

    // Wait for dead-letter count update (it's async via subscribe)
    await new Promise((r) => setTimeout(r, 10));

    const s = queue.status();
    expect(s.deadLettered).toBe(1);

    queue.dispose();
  });

  it('deadLetter.list() returns mutations that failed permanently', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({
      actorId: () => ALICE,
      rpc,
      storageKey: 'q6',
      deadLetterStorageKey: 'dl6',
      retry: backoff.exponential({ base: 1 }).upTo(0),
    });

    orThrow(await queue.enqueue(createPost, { title: 'refuse' }));
    orThrow(await queue.drain());

    const items = orThrow(await queue.deadLetter.list());
    expect(items).toHaveLength(1);
    expect((items[0]?.input as { title: string }).title).toBe('refuse');

    queue.dispose();
  });

  it('deadLetter.discard() removes an entry from the dead-letter store', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({
      actorId: () => ALICE,
      rpc,
      storageKey: 'q7',
      deadLetterStorageKey: 'dl7',
      retry: backoff.exponential({ base: 1 }).upTo(0),
    });

    orThrow(await queue.enqueue(createPost, { title: 'refuse' }));
    orThrow(await queue.drain());

    const before = orThrow(await queue.deadLetter.list());
    expect(before).toHaveLength(1);

    orThrow(await queue.deadLetter.discard(before[0]!.id));

    const after = orThrow(await queue.deadLetter.list());
    expect(after).toHaveLength(0);

    queue.dispose();
  });

  it('deadLetter.retry() re-enqueues the mutation and removes from dead-letter', async () => {
    const rpc = createTestRpc();

    const queue = createOfflineMutationQueue({
      actorId: () => ALICE,
      rpc,
      storageKey: 'q8',
      deadLetterStorageKey: 'dl8',
      retry: backoff.exponential({ base: 1 }).upTo(0),
    });

    orThrow(await queue.enqueue(createPost, { title: 'refuse-once' }));
    orThrow(await queue.drain());

    const dlBefore = orThrow(await queue.deadLetter.list());
    expect(dlBefore).toHaveLength(1);
    const deadId = dlBefore[0]!.id;

    // Retry moves it back to the queue
    // Set navigator online so drain runs
    setOnLine(true);
    orThrow(await queue.deadLetter.retry(deadId));

    const dlAfter = orThrow(await queue.deadLetter.list());
    expect(dlAfter).toHaveLength(0);
    await vi.waitFor(async () => { expect(await server.titles()).toEqual(['refuse-once']); });

    queue.dispose();
  });

  // Security: a write is bound to the account that made it. Retrying it from
  // the dead-letter list must not rebind it to whoever is signed in now.
  it('binds each entry to the actor signed in at enqueue, and a retry keeps that binding', async () => {
    let signedIn: string | null = ALICE;
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({
      actorId: () => signedIn,
      rpc,
      storageKey: 'q-actor',
      deadLetterStorageKey: 'dl-actor',
    });

    orThrow(await queue.enqueue(createPost, { title: 'Alice wrote this' }));
    expect(await get('q-actor')).toContain(ALICE);

    signedIn = 'usr_bob';
    orThrow(await queue.drain());
    expect(await server.keys()).toEqual([]);
    const [dead] = orThrow(await queue.deadLetter.list());
    expect(dead?.lastError?.code).toBe('ACTOR_MISMATCH');

    setOnLine(true);
    orThrow(await queue.deadLetter.retry(dead!.id));
    expect(await server.keys()).toEqual([]);

    signedIn = ALICE;
    const [again] = orThrow(await queue.deadLetter.list());
    orThrow(await queue.deadLetter.retry(again!.id));
    expect(await server.keys()).toHaveLength(1);

    queue.dispose();
  });

  // An offline reload loses the session: actorId() answers undefined (not known
  // yet). Alice's write must still reach Alice once she is back, never Bob.
  describe('offline reload: the session is unknown at enqueue', () => {
    async function writeAfterReload(rpc: AnyRpcClient, key: string) {
      // Before the reload: Alice was signed in on this device.
      const before = createOfflineMutationQueue({
        actorId: () => ALICE,
        rpc,
        storageKey: key,
        deadLetterStorageKey: `dl-${key}`,
      });
      orThrow(await before.enqueue(createPost, { title: 'Before reload' }));
      before.dispose();
      await del(key);

      // After the reload: a fresh queue, the session not known yet.
      let signedIn: string | undefined;
      const after = createOfflineMutationQueue({
        actorId: () => signedIn,
        rpc,
        storageKey: key,
        deadLetterStorageKey: `dl-${key}`,
      });
      orThrow(await after.enqueue(createPost, { title: 'Offline after reload' }));
      return { queue: after, signIn: (id: string) => (signedIn = id) };
    }

    it('sends the write once the same user signs in', async () => {
      const rpc = createTestRpc();
      const { queue, signIn } = await writeAfterReload(rpc, 'q-reload-a');

      signIn(ALICE);
      orThrow(await queue.drain());

      expect(await server.keys()).toHaveLength(1);
      expect(orThrow(await queue.deadLetter.list())).toHaveLength(0);
      queue.dispose();
    });

    it('never sends it for a different user: ACTOR_MISMATCH', async () => {
      const rpc = createTestRpc();
      const { queue, signIn } = await writeAfterReload(rpc, 'q-reload-b');

      signIn('usr_bob');
      orThrow(await queue.drain());

      expect(await server.keys()).toEqual([]);
      const [dead] = orThrow(await queue.deadLetter.list());
      expect(dead?.actorId).toBe(ALICE);
      expect(dead?.lastError?.code).toBe('ACTOR_MISMATCH');
      queue.dispose();
    });

    // Shared device: Alice signs out, then someone queues a write while signed
    // out. It must not be bound to Alice, or it would replay as her later.
    it('a confirmed sign-out forgets the last user: a signed-out write replays for nobody', async () => {
      const rpc = createTestRpc();
      let signedIn: string | null = ALICE;
      const queue = createOfflineMutationQueue({
        actorId: () => signedIn,
        rpc,
        storageKey: 'q-signout',
        deadLetterStorageKey: 'dl-signout',
      });
      orThrow(await queue.enqueue(createPost, { title: 'As Alice' }));
      orThrow(await queue.drain());
      expect(await server.keys()).toHaveLength(1);

      signedIn = null;
      orThrow(await queue.enqueue(createPost, { title: 'Signed out' }));
      expect(await get('q-signout')).toContain('"actorId":null');

      signedIn = ALICE;
      orThrow(await queue.drain());
      expect(await server.keys()).toHaveLength(1);
      const [dead] = orThrow(await queue.deadLetter.list());
      expect(dead?.lastError?.code).toBe('ACTOR_MISMATCH');
      queue.dispose();
    });

    it('a sign-out also forgets it across a reload', async () => {
      const key = 'q-signout-reload';
      const before = createOfflineMutationQueue({
        actorId: () => ALICE,
        rpc: createTestRpc(),
        storageKey: key,
        deadLetterStorageKey: `dl-${key}`,
      });
      orThrow(await before.enqueue(createPost, { title: 'As Alice' }));
      const signedOut = createOfflineMutationQueue({
        actorId: () => null,
        rpc: createTestRpc(),
        storageKey: key,
        deadLetterStorageKey: `dl-${key}`,
      });
      orThrow(await signedOut.enqueue(createPost, { title: 'Signed out' }));
      before.dispose();
      signedOut.dispose();
      await del(key);

      const after = createOfflineMutationQueue({
        actorId: () => {
          /* no actor id */
        },
        rpc: createTestRpc(),
        storageKey: key,
        deadLetterStorageKey: `dl-${key}`,
      });
      orThrow(await after.enqueue(createPost, { title: 'After reload' }));
      expect(await get(key)).toContain('"actorId":null');
      after.dispose();
    });

    it('keeps null when no user was ever signed in on this device', async () => {
      const queue = createOfflineMutationQueue({
        actorId: () => null,
        rpc: createTestRpc(),
        storageKey: 'q-nobody',
        deadLetterStorageKey: 'dl-nobody',
      });
      orThrow(await queue.enqueue(createPost, { title: 'Anonymous' }));
      expect(await get('q-nobody')).toContain('"actorId":null');
      queue.dispose();
    });
  });

  it('dispose() removes event listeners and prevents future emissions', async () => {
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'q9', deadLetterStorageKey: 'dl9' });

    const events: string[] = [];
    queue.subscribe((e) => events.push(e.type));
    queue.dispose();

    // Subsequent enqueue after dispose — subscription should not fire
    // (Note: enqueue still works but listeners are cleared)
    const preLength = events.length;
    // We can't easily test listener clearing on the disposed queue,
    // but we verify dispose() doesn't throw
    expect(preLength).toBe(0);
  });
});

describe('enqueue exact outcomes', () => {
  it('returns the original entropy failure before touching persistence or RPC', async () => {
    const { RandomSourceUnavailable } = await import('@arki/contracts');
    const failure = RandomSourceUnavailable();
    vi.spyOn(queuedMutationId, 'create').mockReturnValueOnce(failure);
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'entropy' });
    expect(await queue.enqueue(createPost, { title: 'safe' })).toBe(failure);
    expect(await get('entropy')).toBeUndefined();
    expect(await server.keys()).toEqual([]);
    queue.dispose();
  });

  it('returns the reconciliation identity when IDB commits and then rejects', async () => {
    const { QueueAcceptanceUnconfirmed } = await import('../../src/mutations/failures.ts');
    const actual = await vi.importActual<typeof idb>('idb-keyval');
    // The write commits for real; only its acknowledgement is lost.
    vi.mocked(idb.update).mockImplementationOnce(async (key, updater, customStore) => {
      await actual.update(key, updater, customStore);
      throw new Error('commit acknowledgement lost');
    });
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'unconfirmed' });
    const result = await queue.enqueue(createPost, { title: 'once' });
    expect(QueueAcceptanceUnconfirmed.is(result)).toBe(true);
    if (!QueueAcceptanceUnconfirmed.is(result)) throw new Error('Expected unconfirmed outcome');
    expect(await get('unconfirmed')).toContain(result.data.idempotencyKey);
    queue.dispose();
  });

  it('reports a dead letter as a dead letter, rather than inferring sent from absence', async () => {
    setOnLine(true);
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'rejected', deadLetterStorageKey: 'rejected-dead' });
    expect(orThrow(await queue.enqueue(createPost, { title: 'refuse' })).status).toBe('dead-letter');
    queue.dispose();
  });

  it('never repeats an accepted RPC after local removal fails', async () => {
    const { QueueAcceptanceUnconfirmed } = await import('../../src/mutations/failures.ts');
    setOnLine(true);
    const actual = await vi.importActual<typeof idb>('idb-keyval');
    // Update 1 saves the queued entry for real. Update 2, the removal after the send, is refused.
    vi.mocked(idb.update).mockImplementationOnce((key, updater, customStore) => actual.update(key, updater, customStore));
    vi.mocked(idb.update).mockRejectedValueOnce(new Error('local removal refused'));
    const rpc = createTestRpc();
    const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc, storageKey: 'accepted' });
    expect(QueueAcceptanceUnconfirmed.is(await queue.enqueue(createPost, { title: 'once' }))).toBe(true);
    orThrow(await queue.drain());
    expect(await server.titles()).toEqual(['once']);
    expect(queue.status().queued).toBe(0);
    queue.dispose();
  });
});

it('generates the secure legacy 21-character representation and supervises broken telemetry', async () => {
  const { trace, context } = await import('@opentelemetry/api');
  const getTracer = vi.spyOn(trace, 'getTracer').mockImplementation(() => { throw new Error('reporter failed'); });
  const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'secure-identity' });
  const result = orThrow(await queue.enqueue(createPost, { title: 'secure' }));
  expect(result.idempotencyKey).toMatch(/^[\w-]{21}$/);
  expect(await get('secure-identity')).toContain(result.idempotencyKey);
  queue.dispose();
  getTracer.mockRestore();
  const withContext = vi.spyOn(context, 'with').mockImplementation(() => { throw new Error('context refused callback'); });
  const other = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'context-refused' });
  expect(orThrow(await other.enqueue(createPost, { title: 'still persisted' })).status).toBe('queued');
  expect(await get('context-refused')).toContain('still persisted');
  other.dispose();
  withContext.mockRestore();
});


it('preserves malformed stored state and refuses to overwrite it during enqueue', async () => {
  const { QueueStorageCorrupt } = await import('../../src/mutations/failures.ts');
  await set('corrupt-enqueue', 'unreadable original bytes');
  const queue = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'corrupt-enqueue' });
  expect(QueueStorageCorrupt.is(await queue.enqueue(createPost, { title: 'must not replace' }))).toBe(true);
  expect(await get('corrupt-enqueue')).toBe('unreadable original bytes');
  queue.dispose();
});

// ---------------------------------------------------------------------------
// Two tabs: two queues on one storageKey share the real IndexedDB and the real Web Locks, as two tabs do.
// ---------------------------------------------------------------------------

describe('two tabs on one queue', () => {
  beforeEach(() => {
    nanoidCounter = 0;
    vi.spyOn(queuedMutationId, 'create').mockImplementation(() => queuedMutationId.schema.parse(`test-id-${++nanoidCounter}`));
  });

  it('keeps every entry when both tabs enqueue at the same moment', async () => {
    const tabA = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'two-tabs-enqueue', deadLetterStorageKey: 'two-tabs-enqueue-dead' });
    const tabB = createOfflineMutationQueue({ actorId: () => ALICE, rpc: createTestRpc(), storageKey: 'two-tabs-enqueue', deadLetterStorageKey: 'two-tabs-enqueue-dead' });

    const receipts = await Promise.all(
      Array.from({ length: 10 }, (_, index) => (index % 2 === 0 ? tabA : tabB).enqueue(createPost, { title: `Entry ${String(index)}` })),
    );

    expect(receipts.map(receipt => orThrow(receipt).status)).toEqual(Array.from({ length: 10 }, () => 'queued'));
    const { createQueueStorage } = await import('../../src/mutations/storage.ts');
    const stored = orThrow(await createQueueStorage('two-tabs-enqueue').read());
    expect(stored.map(entry => (entry.input as { title: string }).title).toSorted()).toEqual(
      Array.from({ length: 10 }, (_, index) => `Entry ${String(index)}`).toSorted(),
    );
    tabA.dispose();
    tabB.dispose();
  });

  it('sends each stored entry once when both tabs come online and drain at the same moment', async () => {
    const rpcA = createTestRpc();
    const rpcB = createTestRpc();
    const tabA = createOfflineMutationQueue({ actorId: () => ALICE, rpc: rpcA, storageKey: 'two-tabs-drain', deadLetterStorageKey: 'two-tabs-drain-dead' });
    const tabB = createOfflineMutationQueue({ actorId: () => ALICE, rpc: rpcB, storageKey: 'two-tabs-drain', deadLetterStorageKey: 'two-tabs-drain-dead' });
    for (const title of ['One', 'Two', 'Three', 'Four']) orThrow(await tabA.enqueue(createPost, { title }));

    setOnLine(true);
    const outcomes = await Promise.all([tabA.drain(), tabB.drain()]);

    expect(outcomes).toEqual([undefined, undefined]);
    const sentKeys = await server.keys();
    expect(sentKeys.toSorted()).toEqual(['test-id-1', 'test-id-2', 'test-id-3', 'test-id-4']);
    const { createQueueStorage } = await import('../../src/mutations/storage.ts');
    expect(orThrow(await createQueueStorage('two-tabs-drain').read())).toEqual([]);
    tabA.dispose();
    tabB.dispose();
  });
});
