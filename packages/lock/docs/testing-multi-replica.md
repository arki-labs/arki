# Testing a multi-replica job


You do not need three processes to test three replicas. Make three managers on one store, and drive time by hand.

- `manualScheduler()` is a clock and a timer set that you move with `advance`. Give the same one to every manager.
- A replica you do not advance is a paused process: its timers never fire.
- `memoryStore().peek(key)` shows the current holder, for assertions.

```ts
import { lockKeySchema } from '@arki/lock/zod';
import { expect, it } from 'vitest';

import { createLocks } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';
import { manualScheduler } from '@arki/lock/testing';

it('keeps two replicas apart, and frees the key when the first one finishes', async () => {
  const store = memoryStore();
  const clock = manualScheduler();
  const a = createLocks({ store, namespace: 'jobs', scheduler: clock });
  const b = createLocks({ store, namespace: 'jobs', scheduler: clock });
  const key = { namespace: 'jobs', name: 'report', full: lockKeySchema.parse('1:4:jobs:6:report') };

  let finish!: () => void;
  const gate = new Promise<void>(resolve => {
    finish = resolve;
  });
  const first = a.mutex('report').tryRun(() => gate);
  await clock.advance('1ms'); // let replica A take the lock

  expect(store.peek(key)).toBeDefined();
  expect(await b.mutex('report').tryRun(() => 'b')).toMatchObject({ code: 'lock.held' });

  finish();
  await first;
  expect(store.peek(key)).toBeUndefined();
  expect(await b.mutex('report').tryRun(() => 'b')).toBe('b');
});
```

To test that a lease survives a long run, use a lease store that takes its clock from your test. `fileStore` does: give it `now` and `scheduler`.

```ts
import { isFailure } from '@arki/failure';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { expect, it } from 'vitest';

import { createLocks, LockHeld } from '@arki/lock';
import { fileStore } from '@arki/lock/file';
import { manualScheduler } from '@arki/lock/testing';

it('renews through a five minute run', async () => {
  const dir = await mkdtemp(nodePath.join(tmpdir(), 'locks-'));
  const clock = manualScheduler();
  const base = Date.now();
  const store = () => fileStore(dir, { stale: 3000, now: () => base + clock.now(), scheduler: clock });
  const a = createLocks({ store: store(), namespace: 'jobs', scheduler: clock });
  const b = createLocks({ store: store(), namespace: 'jobs', scheduler: clock });

  const guard = await a.mutex('long').acquire({ wait: '1s' });
  if (isFailure(guard)) throw new Error(guard.message, { cause: guard });
  await clock.advance('5m'); // the renewal timer fires every second of fake time
  expect(guard.held).toBe(true);
  expect(await b.mutex('long').tryRun(() => 'b')).toMatchObject({ code: 'lock.held' });

  await guard.release();
  expect(await b.mutex('long').tryRun(() => 'b')).toBe('b');
});
```

### Faking `locks` in an app test

The `locks()` unit types its service by the store's guarantees: `LocksFor<G>`, not the store itself. So a test can provide it on another store with the same guarantees. `testStore(guarantees)` from `@arki/lock/testing` is that store: it runs in memory and keeps every promise `guarantees` makes.

- Fences only when `fence` is not `false`. `semaphore` and `readWrite` only when `permits` and `shared` say so.
- On a lease (`kind: 'lease'`), each hold expires `ttl` after it was taken (default `'30s'`), on the scheduler's clock, unless it is renewed. `lead` exists, as on the real store.
- `wait: 'native'` is not simulated: an attempt answers at once and the manager waits for the release. `releasedBy: 'transaction'` frees the key on release, as if each run were its own transaction.

```ts skip="imports ./locks, the reader's own locks() unit"
import { expect, it } from 'vitest';

import { fake } from '@arki/dot';
import { defineApp } from '@arki/dot/unit';
import { createLocks } from '@arki/lock';
import { pgSessionGuarantees } from '@arki/lock/pg';
import { manualScheduler, testStore } from '@arki/lock/testing';

// Your unit: locks({ namespace: 'billing', needs: { db }, store: ({ db }) => pgSession(db) })
import { locking } from './locks';

it('runs the job once while another run holds the key', async () => {
  const clock = manualScheduler();
  const app = await defineApp('billing-test')
    .infra(
      fake(
        locking.provides.locks,
        createLocks({
          store: testStore(pgSessionGuarantees, { scheduler: clock }),
          namespace: 'billing',
          scheduler: clock,
        }),
      ),
    )
    .boot();
  const { locks } = app.services;

  const outer = await locks.mutex('send-invoices').tryRun(() => locks.mutex('send-invoices').tryRun(() => 'inner'));
  // The outer call ran; its value is the inner call's answer: the key is busy, held by the outer call.
  expect(outer).toMatchObject({ code: 'lock.held' });
  await app.dispose();
});
```

For a `pgLease` service, pass `pgLeasePollGuarantees` (and the same `ttl`): the fake then has `lead` and `semaphore`, and its leases run out when you `advance` the clock past the ttl without renewing.

