import { QueueStorageUnavailable } from '../../src/mutations/failures.ts';
import { orThrow } from '@arki/failure';
import { backoff } from '@arki/resilience';
import { queuedMutationId, mutationIdempotencyKey } from '../../src/mutations/identity.ts';
import { describe, it, expect, vi, beforeEach, afterEach, inject } from 'vitest';
import { createTestRpc, testServer } from '../support/rpc-client.ts';
import type { QueuedMutation, QueueEvent } from '../../src/mutations/queue.ts';
import type { ReplayLoopOptions } from '../../src/mutations/replay.ts';
import * as idb from 'idb-keyval';

// Real IndexedDB and real Web Locks in real Chromium. `spy: true` keeps every idb-keyval call real; a
// test that needs IndexedDB to fail makes one call fail with `mockRejectedValueOnce`.
vi.mock('idb-keyval', { spy: true });

const { createReplayLoop } = await import('../../src/mutations/replay.ts');
const { createQueueStorage } = await import('../../src/mutations/storage.ts');
const { createDeadLetterStore } = await import('../../src/mutations/dead-letter.ts');

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const ALICE = 'usr_alice';

/** A queued `posts.create`; its title decides how the real test server answers (see `support/rpc-server.ts`). */
function makeEntry(id: string, attempts = 0, title = `Task ${id}`): QueuedMutation {
  return {
    id: queuedMutationId.schema.parse(id),
    idempotencyKey: mutationIdempotencyKey.schema.parse(id),
    procedurePath: ['posts', 'create'],
    input: { title },
    actorId: ALICE,
    enqueuedAt: Date.now(),
    attempts,
  };
}

let keyCounter = 0;
/** A key no other test uses, so a drain lock or a stored queue is never shared by accident. */
function nextKey(label: string): string {
  return `replay-${label}-${String(++keyCounter)}`;
}

/** The real queue storage in real IndexedDB, holding `initial`. */
async function makeStorage(initial: QueuedMutation[] = []) {
  const storage = createQueueStorage(nextKey('queue'));
  orThrow(await storage.write(initial));
  return storage;
}

/** The real dead-letter store in real IndexedDB. */
function makeDeadLetterStore() {
  return createDeadLetterStore(nextKey('dead'));
}

/** Everything the dead-letter store holds. */
async function parked(dlStore: ReturnType<typeof makeDeadLetterStore>) {
  return orThrow(await dlStore.list());
}

/** What `createReplayLoop` needs besides the test's own options. */
function lockName(): string {
  return nextKey('drain');
}

/** The real oRPC test server: what it holds and received is what these tests assert on. */
const server = testServer();

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(async () => {
  await idb.clear();
  await server.reset();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ReplayLoop', () => {
  it('preserves storage refusal despite throwing and rejected state observers', async () => {
    const storage = await makeStorage();
    vi.mocked(idb.get).mockRejectedValueOnce(new Error('read denied'));
    const rpc = createTestRpc();
    const options: ReplayLoopOptions = {
      drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc, actorId: () => ALICE,
      retry: backoff.exponential({ base: 0 }).upTo(1), emit: () => { /* No event observer in this refusal test. */ },
      onStateChange: () => { /* Replaced with a malformed JavaScript reporter below. */ },
    };
    Object.defineProperty(options, 'onStateChange', { value: (sending: boolean) => {
      if (sending) throw new Error('observer fault');
      return Promise.reject(new Error('async observer fault'));
    } });
    const loop = createReplayLoop(options);

    expect(QueueStorageUnavailable.is(await loop.drainNow())).toBe(true);
    expect(await server.keys()).toEqual([]);
  });

  it('does not await pending or reentrant observers or repeat accepted sends', async () => {
    const storage = await makeStorage([makeEntry('id-observed')]);
    const rpc = createTestRpc();
    const options: ReplayLoopOptions = {
      drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc, actorId: () => ALICE,
      retry: backoff.exponential({ base: 0 }).upTo(1),
      onStateChange: () => { /* Replaced with a malformed JavaScript reporter below. */ },
      emit: () => { /* Replaced with a pending reporter below. */ },
    };
    Object.defineProperty(options, 'onStateChange', { value: () => loop.drainNow() });
    Object.defineProperty(options, 'emit', { value: () => new Promise<void>(() => { /* Deliberately pending reporter. */ }) });
    const loop = createReplayLoop(options);

    expect(await loop.drainNow()).toBeUndefined();
    expect(await server.keys()).toHaveLength(1);
    expect(await storage.read()).toEqual([]);
  });


  it('happy path: drains 4 mutations in FIFO order with correct Idempotency-Key headers', async () => {
    const entries = [
      makeEntry('id-1'),
      makeEntry('id-2'),
      makeEntry('id-3'),
      makeEntry('id-4'),
    ];
    const storage = await makeStorage(entries);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();
    const events: QueueEvent[] = [];

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 0 }).upTo(3),
      onStateChange: vi.fn(),
      emit: (e) => events.push(e),
    });

    orThrow(await loop.drainNow());

    // All 4 rpc.call invocations happened in FIFO order
    expect(await server.keys()).toHaveLength(4);
    expect(await server.keys()).toEqual([
      'id-1',
      'id-2',
      'id-3',
      'id-4',
    ]);
    // The server stored every post, in order, under the right procedure. It accepts a replay only when the
    // request's Offline-Actor names the signed-in user, so each post being Alice's proves the header was sent.
    const { posts } = await server.list();
    expect(posts.map((post) => post.title)).toEqual(['Task id-1', 'Task id-2', 'Task id-3', 'Task id-4']);
    expect(posts.map((post) => post.authorId)).toEqual([ALICE, ALICE, ALICE, ALICE]);

    // Queue is now empty — write was called to remove each entry
    const remaining = orThrow(await storage.read());
    expect(remaining).toHaveLength(0);

    // 4 'sent' events emitted
    const sentEvents = events.filter((e) => e.type === 'sent');
    expect(sentEvents).toHaveLength(4);

    // Dead-letter store is empty
    expect(await parked(dlStore)).toHaveLength(0);
  });

  it('401 halts the replay loop and emits auth-required; queue entry is preserved', async () => {
    const entries = [makeEntry('id-1', 0, 'unauthorized'), makeEntry('id-2', 0, 'unauthorized')];
    const storage = await makeStorage(entries);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();
    const events: QueueEvent[] = [];

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 0 }).upTo(3),
      onStateChange: vi.fn(),
      emit: (e) => events.push(e),
    });

    orThrow(await loop.drainNow());

    // auth-required was emitted
    expect(events.some((e) => e.type === 'auth-required')).toBe(true);

    // Nothing was dead-lettered
    expect(await parked(dlStore)).toHaveLength(0);

    // Queue entries are still in storage (preserved for retry after auth)
    const remaining = orThrow(await storage.read());
    expect(remaining.length).toBeGreaterThan(0);
  });

  it('4xx non-auth dead-letters the entry and emits dead-letter event', async () => {
    const entries = [makeEntry('id-1', 0, 'refuse')];
    const storage = await makeStorage(entries);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();
    const events: QueueEvent[] = [];

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 0 }).upTo(3),
      onStateChange: vi.fn(),
      emit: (e) => events.push(e),
    });

    orThrow(await loop.drainNow());

    // Entry moved to dead-letter store immediately (no retry for 4xx)
    expect(await parked(dlStore)).toHaveLength(1);
    const [first] = await parked(dlStore);
    expect(first?.id).toBe('id-1');

    // dead-letter event emitted
    expect(events.some((e) => e.type === 'dead-letter')).toBe(true);

    // Queue is empty
    const remaining = orThrow(await storage.read());
    expect(remaining).toHaveLength(0);
  });

  it('5xx retries up to maxRetries then dead-letters', async () => {
    const entries = [makeEntry('id-fail-5xx', 0, 'crash')];
    const storage = await makeStorage(entries);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();
    const events: QueueEvent[] = [];
    const maxRetries = 3;

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 1 }).upTo(maxRetries),
      onStateChange: vi.fn(),
      emit: (e) => events.push(e),
    });

    // Real one-millisecond waits between the retries.
    orThrow(await loop.drainNow());

    // After maxRetries exhausted, entry moves to dead-letter
    expect(await parked(dlStore)).toHaveLength(1);
    const [first] = await parked(dlStore);
    expect(first?.id).toBe('id-fail-5xx');

    // dead-letter event was emitted
    expect(events.some((e) => e.type === 'dead-letter')).toBe(true);

    // Queue is empty
    const remaining = orThrow(await storage.read());
    expect(remaining).toHaveLength(0);
  });

  it('stop() cancels the retry wait of a running drain, and leaves the entry queued with its attempt count', async () => {
    const storage = await makeStorage([makeEntry('id-stop', 0, 'crash')]);
    const rpc = createTestRpc();
    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore: makeDeadLetterStore(),
      rpc,
      // A one-hour wait: the drain can only end early if stop() cuts the wait.
      retry: backoff.exponential({ base: 3_600_000 }).upTo(3),
      onStateChange: vi.fn(),
      emit: vi.fn(),
    });

    const drainPromise = loop.drainNow();
    await vi.waitFor(async () => { expect(await server.keys()).toHaveLength(1); });
    loop.stop();
    orThrow(await drainPromise);

    expect(await server.keys()).toHaveLength(1);
    expect(orThrow(await storage.read())).toMatchObject([{ id: 'id-stop', attempts: 1 }]);
  });

  it('network error retries with backoff and eventually dead-letters', async () => {
    const entries = [makeEntry('id-net-err')];
    const storage = await makeStorage(entries);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc({ url: inject('deadRpcUrl') });
    const events: QueueEvent[] = [];
    const maxRetries = 2;

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 1 }).upTo(maxRetries),
      onStateChange: vi.fn(),
      emit: (e) => events.push(e),
    });

    orThrow(await loop.drainNow());

    // Entry dead-lettered after exhausting retries
    expect(await parked(dlStore)).toHaveLength(1);
    expect(events.some((e) => e.type === 'dead-letter')).toBe(true);
  });

  it('onDeadLetter callback fires when a mutation is dead-lettered', async () => {
    const entries = [makeEntry('id-cb', 0, 'refuse')];
    const storage = await makeStorage(entries);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();
    const onDeadLetter = vi.fn();

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 0 }).upTo(0),
      onStateChange: vi.fn(),
      onDeadLetter,
      emit: vi.fn(),
    });

    orThrow(await loop.drainNow());

    expect(onDeadLetter).toHaveBeenCalledOnce();
    expect(onDeadLetter.mock.calls[0]?.[0]).toMatchObject({ id: 'id-cb' });
    expect(onDeadLetter.mock.calls[0]?.[1]).toBeInstanceOf(Error);
  });

  it('onStateChange(true) fires at start and onStateChange(false) fires at end of drain', async () => {
    const storage = await makeStorage([makeEntry('id-state')]);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();
    const stateChanges: boolean[] = [];

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 0 }).upTo(3),
      onStateChange: (sending) => stateChanges.push(sending),
      emit: vi.fn(),
    });

    orThrow(await loop.drainNow());

    expect(stateChanges[0]).toBe(true);
    expect(stateChanges.at(-1)).toBe(false);
  });

  it('drainNow() when queue is empty completes without rpc.call', async () => {
    const storage = await makeStorage([]);
    const dlStore = makeDeadLetterStore();
    const rpc = createTestRpc();

    const loop = createReplayLoop({
      drainLockName: lockName(),
      actorId: () => ALICE,
      storage,
      dlStore,
      rpc,
      retry: backoff.exponential({ base: 0 }).upTo(3),
      onStateChange: vi.fn(),
      emit: vi.fn(),
    });

    orThrow(await loop.drainNow());

    expect(await server.keys()).toEqual([]);
  });

  // Security: the request carries the session signed in at replay, not the one
  // that queued the write. Without the actor check, Alice's offline write
  // would be created in Bob's account when Bob signs in on the same browser.
  describe('account switch', () => {
    async function loopFor(signedIn: () => string | null, entries: QueuedMutation[], afterSent: () => void = () => { /* nothing to do */ }) {
      const storage = await makeStorage(entries);
      const dlStore = makeDeadLetterStore();
      // The server sees the same user the loop does: a browser has one session.
      const rpc = createTestRpc({ signedInAs: signedIn });
      const events: QueueEvent[] = [];
      const onDeadLetter = vi.fn();
      const loop = createReplayLoop({
      drainLockName: lockName(),
        actorId: signedIn,
        storage,
        dlStore,
        rpc,
        retry: backoff.exponential({ base: 0 }).upTo(3),
        onDeadLetter,
        onStateChange: vi.fn(),
        emit: (e) => {
          events.push(e);
          if (e.type === 'sent') afterSent();
        },
      });
      return { loop, storage, dlStore, events, onDeadLetter };
    }

    it("never sends Alice's queued write while Bob is signed in; dead-letters it as ACTOR_MISMATCH", async () => {
      const { loop, storage, dlStore, events, onDeadLetter } = await loopFor(() => 'usr_bob', [makeEntry('id-1')]);

      orThrow(await loop.drainNow());

      expect(await server.keys()).toEqual([]);
      expect(orThrow(await storage.read())).toHaveLength(0);
      expect(await parked(dlStore)).toHaveLength(1);
      const [first] = await parked(dlStore);
      expect(first?.lastError?.code).toBe('ACTOR_MISMATCH');
      expect(first?.actorId).toBe(ALICE);
      expect(events.some((e) => e.type === 'dead-letter')).toBe(true);
      expect(onDeadLetter).toHaveBeenCalledOnce();
    });

    it('keeps the write queued and asks for sign-in when nobody is signed in', async () => {
      const { loop, storage, dlStore, events } = await loopFor(() => null, [makeEntry('id-1')]);

      orThrow(await loop.drainNow());

      expect(await server.keys()).toEqual([]);
      expect(orThrow(await storage.read())).toHaveLength(1);
      expect(await parked(dlStore)).toHaveLength(0);
      expect(events.map((e) => e.type)).toEqual(['auth-required']);
    });

    it('sends the write once Alice signs back in, with no online event needed', async () => {
      let signedIn: string | null = null;
      const { loop, storage } = await loopFor(() => signedIn, [makeEntry('id-1')]);

      orThrow(await loop.drainNow());
      expect(await server.keys()).toEqual([]);

      signedIn = ALICE;
      orThrow(await loop.drainNow());

      expect(await server.keys()).toHaveLength(1);
      expect(orThrow(await storage.read())).toHaveLength(0);
    });

    // The session can change while a pass runs. Reading it once per pass would
    // send Alice's second write with Bob's cookie.
    it('re-reads the actor before each entry: a switch mid-pass dead-letters the rest, unsent', async () => {
      let signedIn: string | null = ALICE;
      // The session changes the moment the first write is confirmed sent.
      const { loop, dlStore } = await loopFor(() => signedIn, [makeEntry('id-1'), makeEntry('id-2')], () => { signedIn = 'usr_bob'; });

      orThrow(await loop.drainNow());

      expect(await server.keys()).toEqual(['id-1']);
      const deadLetters = await parked(dlStore);
      expect(deadLetters.map((m) => [m.id, m.lastError?.code])).toEqual([['id-2', 'ACTOR_MISMATCH']]);
    });

    it('re-reads the actor before each retry: a switch during backoff dead-letters the write, unsent', async () => {
      let signedIn: string | null = ALICE;
      const storage = await makeStorage([makeEntry('id-1', 0, 'crash')]);
      const dlStore = makeDeadLetterStore();
      const rpc = createTestRpc();
      const loop = createReplayLoop({
      drainLockName: lockName(),
        actorId: () => signedIn,
        storage,
        dlStore,
        rpc,
        // The retry filter runs when the schedule is asked for the next wait: the account switches there.
        retry: backoff
          .exponential({ base: 0 })
          .upTo(3)
          .while(() => {
            signedIn = 'usr_bob';
            return true;
          }),
        onStateChange: vi.fn(),
        emit: vi.fn(),
      });

      orThrow(await loop.drainNow());

      expect(await server.keys()).toHaveLength(1);
      const [first] = await parked(dlStore);
      expect(first?.lastError?.code).toBe('ACTOR_MISMATCH');
    });

    it("sends Bob's own writes and dead-letters only Alice's in a mixed queue", async () => {
      const bobs: QueuedMutation = { ...makeEntry('id-2'), actorId: 'usr_bob' };
      const { loop, dlStore } = await loopFor(() => 'usr_bob', [makeEntry('id-1'), bobs]);

      orThrow(await loop.drainNow());

      expect(await server.keys()).toEqual(['id-2']);
      const deadLetters = await parked(dlStore);
      expect(deadLetters.map((m) => m.id)).toEqual(['id-1']);
    });
  });
});

it('returns the accepted effect identity when local cleanup is unconfirmed, then only retries cleanup', async () => {
  const { QueueEffectUnconfirmed } = await import('../../src/mutations/failures.ts');
  const entry = makeEntry('accepted-effect');
  const storage = await makeStorage([entry]);
  // The first IndexedDB update after the send is the removal of the sent entry.
  vi.mocked(idb.update).mockRejectedValueOnce(new Error('local removal refused'));
  let actor = ALICE;
  const loop = createReplayLoop({ drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc: createTestRpc(), actorId: () => actor, retry: backoff.exponential({ base: 0 }).upTo(1), onStateChange: vi.fn(), emit: vi.fn() });
  const outcome = await loop.drainNow();
  expect(QueueEffectUnconfirmed.is(outcome)).toBe(true);
  if (!QueueEffectUnconfirmed.is(outcome)) throw new Error('Expected accepted effect reconciliation');
  expect(outcome.data).toEqual({ id: entry.id, idempotencyKey: entry.idempotencyKey });
  actor = 'usr_bob';
  orThrow(await loop.drainNow());
  expect(await server.keys()).toHaveLength(1);
  expect(orThrow(await storage.read())).toEqual([]);
});

it('preserves the queue if parking a dead letter fails', async () => {
  const { QueuePersistenceUnconfirmed } = await import('../../src/mutations/failures.ts');
  const entry = makeEntry('park-refused', 0, 'refuse');
  const storage = await makeStorage([entry]);
  const dead = makeDeadLetterStore();
  // The first IndexedDB update is the dead-letter store taking the entry.
  vi.mocked(idb.update).mockRejectedValueOnce(new Error('park refused'));
  const loop = createReplayLoop({ drainLockName: lockName(), storage, dlStore: dead, rpc: createTestRpc(), actorId: () => ALICE, retry: backoff.exponential({ base: 0 }).upTo(1), onStateChange: vi.fn(), emit: vi.fn() });
  expect(QueuePersistenceUnconfirmed.is(await loop.drainNow())).toBe(true);
  expect(orThrow(await storage.read())).toEqual([entry]);
});

it('halts with the original returned defect instead of reporting success or retrying it', async () => {
  const { UnexpectedDefect } = await import('@arki/failure');
  const failure = UnexpectedDefect({ cause: new Error('adapter defect') });
  const call = vi.fn(() => Promise.resolve(failure));
  const storage = await makeStorage([makeEntry('fatal-response')]);
  const loop = createReplayLoop({ drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc: { call }, actorId: () => ALICE, retry: backoff.exponential({ base: 0 }).upTo(5), onStateChange: vi.fn(), emit: vi.fn() });
  expect(await loop.drainNow()).toBe(failure);
  expect(call).toHaveBeenCalledTimes(1);
  expect(orThrow(await storage.read())).toHaveLength(1);
});

it('normalizes an answer that is not RPC as a defect without a blind retry', async () => {
  const { UnexpectedDefect } = await import('@arki/failure');
  // The server answers 200 with a broken JSON body: the client cannot read it and throws an error with no HTTP status.
  const rpc = createTestRpc({ url: inject('notRpcUrl') });
  const storage = await makeStorage([makeEntry('unknown-transport')]);
  const loop = createReplayLoop({ drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc, actorId: () => ALICE, retry: backoff.exponential({ base: 0 }).upTo(5), onStateChange: vi.fn(), emit: vi.fn() });
  expect(UnexpectedDefect.is(await loop.drainNow())).toBe(true);
  expect(orThrow(await storage.read())).toHaveLength(1);
});

it('resumes an authentication halt on an explicit drain', async () => {
  let authenticated = false;
  // The session is gone until the user signs in again: the server answers 401.
  const rpc = createTestRpc({ signedInAs: () => authenticated ? ALICE : null });
  const storage = await makeStorage([makeEntry('auth-resume')]);
  const loop = createReplayLoop({ drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc, actorId: () => ALICE, retry: backoff.exponential({ base: 0 }).upTo(1), onStateChange: vi.fn(), emit: vi.fn() });
  orThrow(await loop.drainNow());
  expect(orThrow(await storage.read())).toHaveLength(1);
  authenticated = true;
  orThrow(await loop.drainNow());
  expect(orThrow(await storage.read())).toEqual([]);
});

it('reconciles removal that committed before its acknowledgement failed', async () => {
  const { QueueEffectUnconfirmed } = await import('../../src/mutations/failures.ts');
  const entry = makeEntry('cleanup-committed');
  const storage = await makeStorage([entry]);
  const actual = await vi.importActual<typeof idb>('idb-keyval');
  // The removal commits for real; only its acknowledgement is lost.
  vi.mocked(idb.update).mockImplementationOnce(async (key, updater, customStore) => {
    await actual.update(key, updater, customStore);
    throw new Error('commit acknowledgement lost');
  });
  const events: QueueEvent[] = [];
  const loop = createReplayLoop({ drainLockName: lockName(), storage, dlStore: makeDeadLetterStore(), rpc: createTestRpc(), actorId: () => ALICE, retry: backoff.exponential({ base: 0 }).upTo(1), onStateChange: vi.fn(), emit: event => { events.push(event); } });
  expect(QueueEffectUnconfirmed.is(await loop.drainNow())).toBe(true);
  orThrow(await loop.drainNow());
  expect(await server.keys()).toHaveLength(1);
  expect(events.filter(event => event.type === 'sent')).toHaveLength(1);
});
