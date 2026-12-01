import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as idb from 'idb-keyval';

import { QueueTransportUnavailable } from '../../src/mutations/failures.ts';
import type { AnyRpcClient } from '../../src/mutations/queue.ts';

// This suite runs in Node, where there is no IndexedDB. `spy: true` keeps every idb-keyval call real and
// lets the test see whether the queue touched it at all.
vi.mock('idb-keyval', { spy: true });

const { createOfflineMutationQueue } = await import('../../src/mutations/queue.ts');

const rpc: AnyRpcClient = { call: vi.fn(() => Promise.resolve(QueueTransportUnavailable())) };

describe('OfflineMutationQueue without IndexedDB', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Regression — production Avocabo SSR crash: top-level
  // `createOfflineRuntime` evaluates during SSR, where `indexedDB` is undefined.
  // The factory must not touch idb-keyval at construction when there is no
  // IndexedDB (SSR, React Native). See queue.ts `hasIndexedDb` guard.
  it('does not touch idb-keyval during construction when there is no IndexedDB (SSR)', () => {
    expect(typeof indexedDB).toBe('undefined');
    const queue = createOfflineMutationQueue({
      actorId: () => 'usr_alice',
      rpc,
      storageKey: 'q-ssr',
      deadLetterStorageKey: 'dl-ssr',
    });

    expect(vi.mocked(idb.get)).not.toHaveBeenCalled();
    expect(queue.status()).toEqual({ queued: 0, sending: false, deadLettered: 0, failure: null });

    queue.dispose();
  });
});
