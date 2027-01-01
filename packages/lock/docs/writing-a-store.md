# Writing a store


A store is any object with this shape. The conformance suite (below) tells you if yours is right.

```ts
import type { Grant, Guarantees, Key, ReleaseOutcome, Store } from '@arki/lock';

// A toy store, only to show the shape.
const guarantees = {
  kind: 'hold',
  scope: 'process',
  wait: 'poll',
  shared: false,
  permits: false,
  fence: false,
  releasedOnCrash: 'immediate',
  clock: 'none',
  poolerSafe: true,
  runtimes: ['node', 'bun', 'deno'],
} as const satisfies Guarantees;

export function toyStore(): Store<typeof guarantees> {
  const owners = new Map<string, string>();
  return {
    name: 'toy',
    guarantees,
    acquire(key: Key, req): Promise<Grant | undefined> {
      if (owners.has(key.full)) return Promise.resolve(undefined);
      owners.set(key.full, req.token);
      return Promise.resolve({ key, token: req.token });
    },
    release(grant: Grant): Promise<ReleaseOutcome> {
      if (owners.get(grant.key.full) !== grant.token) return Promise.resolve('not-owner');
      owners.delete(grant.key.full);
      return Promise.resolve('released');
    },
  };
}
```

The port:

| Member                                | Required                 | Meaning                                                                                            |
| ------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| `name`, `guarantees`                  | yes                      | Shown in logs and in `dot explain`. The handle types derive from `guarantees`.                     |
| `acquire(key, req)`                   | yes                      | One atomic attempt. `undefined` means held by someone else. `req.token` is fresh for each attempt. |
| `release(grant)`                      | yes                      | Owner-checked. Answers `released`, `not-owner` or `unknown`.                                       |
| `ttlMs`                               | lease stores             | The lease length. Configured once on the store. The manager reads it.                              |
| `extend(grant, ttlMs)`                | lease stores             | `false` means the lease is gone. It is never revived.                                              |
| `waitFor(key, signal)`, `waiter(key)` | no                       | A wake-up hook. Without it, the manager waits with full-jitter backoff from 50 ms to 1 s.          |
| `permits`, `shared`                   | when `guarantees` say so | The semaphore and read/write protocols.                                                            |
| `dispose()`                           | no                       | Closes connections.                                                                                |

### The three atomicity rules

1. **Acquire checks expiry inside the write.** "Is it free or expired?" and "take it" must be one atomic step. Two steps are a race.
2. **`extend` and `release` compare the token, in the same step.** An old owner must never extend or release a successor's lock.
3. **An expired lease does not exist, for every method.** `acquire` may take it, and `extend` must refuse it. A lease that expired is never revived.

Each case of the conformance suite exists to catch one race:

| Contract case                                                                               | The race it prevents                 |
| ------------------------------------------------------------------------------------------- | ------------------------------------ |
| mutual exclusion under many concurrent `tryRun`                                             | two holders after a lost update      |
| a crashed holder frees the key within the declared bound                                    | a lock stuck forever                 |
| fence strictly increases across release and re-acquire                                      | a fence that repeats or goes down    |
| release by another owner reports `not-owner` and keeps the lock                             | a stale owner freeing a live lock    |
| extend of an expired lease never revives it                                                 | a lease that expired, then came back |
| a stale owner after takeover can neither extend nor release                                 | an old owner damaging its successor  |
| acquire racing release and extend never gives two holders                                   | the check-then-write gap             |
| rounds of races give one winner and growing fences                                          | rare interleavings                   |
| an outage surfaces as `LockError{code:'store'}`                                             | a failed store read as free or held  |
| keys are case-sensitive, Unicode-exact, up to 512 bytes                                     | two names sharing one lock           |
| permits never exceed the limit with mixed weights                                           | oversubscription                     |
| a conflicting limit while held is a `config` error                                          | two callers disagreeing on the size  |
| readers overlap; a writer excludes all; a waiting writer stops new readers (where declared) | a writer sneaking in beside a reader |
| a mutex, a semaphore and a readWrite with one name do not block each other                  | key families that collide            |

```ts
import { memoryStore } from '@arki/lock/memory';
import { describeStoreContract } from '@arki/lock/testing';

// Your store's own test file. Build a FRESH store for each case.
describeStoreContract('memory', () => memoryStore(), { concurrent: true });
```

For a lease store, pass `advanceTime` (it must move the store's clock and the scheduler it shares) and `ttl`, so the expiry cases can run. A case the store cannot support is reported as skipped, with the reason. A case the store fails throws `LockError` with code `contract` (`ARKI_LOCK_E008`), and the message names the broken guarantee. Pass a `scheduler` in the options when the store was built with one, or return a per-case `{ store, advanceTime, ttl, scheduler }` object (`CaseStore`) from `makeStore` when each case needs its own clock. `chaos(makeStore, hooks)` adds cases that need you to break something (`killHolder`, `failRenewals`, `dropConnection`, `skewClock`). `replicaCases(makeStore)` is a fast-check property that runs three replicas against one store. Both return arrays of cases. Nothing runs until you register them:

```ts
import { memoryStore } from '@arki/lock/memory';
import { chaos, describeCases, replicaCases } from '@arki/lock/testing';

describeCases(
  'memory replicas',
  replicaCases(() => memoryStore()),
);
describeCases(
  'memory chaos',
  chaos(() => memoryStore(), {}),
); // no hooks: every case skips, with a reason
```

A lease store with a permits or read/write protocol must give it an `extend`, or `createLocks` throws `config`.

ORM notes:

- **Drizzle:** write the acquire as `insert(...).onConflictDoUpdate({ target, set, setWhere })`, where `setWhere` is the "free or expired" test. One statement, one atomic step. `pgLease` is a worked example.
- **Prisma:** use `$queryRaw` for the acquire (an `INSERT ... ON CONFLICT ... WHERE ... RETURNING`), and `updateMany(...).count` for `extend` and `release`: a count of `0` means "not the owner".

