# @arki/lock

> Distributed locks and semaphores for TypeScript, over memory, Postgres, SQLite, Redis and file stores.

`@arki/lock` makes sure only one caller (or a set number of callers) runs a piece of work at a time, even across several servers. Use it when two copies of a job must not overlap, or when only one replica should lead.

A lock keeps jobs apart. It does not make a write safe by itself. Read [Which lock do I need](#which-lock-do-i-need) and the [production checklist](#production-checklist).

**Contents**

- [Install](#install) and [Quick start](#quick-start)
- [Common tasks](#common-tasks) and [Which lock do I need](#which-lock-do-i-need)
- [The verbs](#the-verbs) and [Stores and guarantees](#stores-and-guarantees)
- [Using the fence](#using-the-fence), [Dot integration](#dot-integration), [Production checklist](#production-checklist)
- [Observability](#observability), [Failure behaviour](#failure-behaviour), [Limits](#limits), [Public imports](#public-imports)
- More: [stores in detail](./docs/stores.md), [writing a store](./docs/writing-a-store.md), [testing a multi-replica job](./docs/testing-multi-replica.md), [design notes](./docs/design-notes.md), [benchmarks](./docs/benchmarks.md), [runtimes](./docs/runtimes.md)

## Install

```sh
bun add @arki/lock @arki/failure
# or
npm install @arki/lock @arki/failure
```

`@arki/failure` gives you `isFailure`. The root package has no database code. Each store lives on its own import path, and you install only the client it needs:

| Store | Import | Also install |
| --- | --- | --- |
| Memory | `@arki/lock/memory` | nothing |
| File | `@arki/lock/file` | nothing |
| Postgres | `@arki/lock/pg` or `@arki/lock/pg/lease` | `drizzle-orm` and a Postgres driver |
| SQLite | `@arki/lock/sqlite` | `drizzle-orm` and a SQLite driver |
| Redis | `@arki/lock/redis` | `ioredis` |

## Quick start

Run a job so that only one caller runs it at a time.

```ts from="examples/nightly.ts#quick-start"
import { isFailure } from '@arki/failure';
import { createLocks, LockHeld } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';

const locks = createLocks({ store: memoryStore(), namespace: 'pizzeria' });

/** Grab the last slice unless someone else is already reaching for it. */
export async function grabLastSlice(grab: () => Promise<number>) {
  const result = await locks.mutex('last-slice').tryRun(async ({ signal }) => {
    signal.throwIfAborted(); // aborts if the lock is lost
    return grab();
  });
  if (LockHeld.is(result)) return 'skipped: someone else already has the last slice';
  if (isFailure(result)) return result;
  return `sent ${result}`;
}

/** Two callers at once: one runs, the other is told the lock is busy. */
export async function overlap() {
  const first = grabLastSlice(async () => {
    await new Promise(resolve => setTimeout(resolve, 20)); // the first caller is slow
    return 3;
  });
  await Promise.resolve();
  const second = await grabLastSlice(async () => 3);
  return [await first, second] as const;
}
// `await overlap()` gives ['sent 3', 'skipped: someone else already has the last slice']
```

`tryRun` runs the callback when the lock is free and returns `LockHeld` when it is not. With two callers at once, one runs and the other is told.

## When not to use this

- **To protect a database invariant.** Use a constraint, a conditional write or a transaction. A lock decides who starts; the database decides what commits.
- **For a write you cannot undo and cannot fence.** A paused process can still write after its lease ended unless the resource checks a fence.
- **For rate limits or throttles.** A limiter is not a lock.
- **For a queue's unique jobs.** That belongs to the queue, built on `tryAcquire`.
- **For quorum across independent Redis nodes.** Redlock is not built. See [design notes](./docs/design-notes.md).

## Runtime support

Node, Bun and Deno. The memory store also runs in browsers and on Hermes. The other stores need their client and a server runtime. The full table, and the React Native note, are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Each task below is a complete file once you add the imports shown. The Mutex, Semaphore and Read/write examples in [The verbs](#the-verbs) show more.

1. **Skip a job when another run is active.** `mutex('key').tryRun(fn)` and check `LockHeld.is(result)`. This is the quick start.
2. **Wait for your turn.** `mutex('key').run(fn, { wait: '5s' })`. You get `LockHeld` when still busy after the wait.
3. **Limit parallel work to N.** `semaphore('key', { limit: 4 }).run(fn)`. See [Semaphore](#semaphore).
4. **Elect one leader.** `mutex('key').lead(fn, { signal })` on a lease store. See [Leader election](#leader-election-lead).

## Which lock do I need

Pick the narrowest tool that protects the thing you care about. A lock decides who may start. A constraint, a conditional write or an idempotency key decides what is allowed to commit.

```mermaid
flowchart TD
  A[What are you protecting?] --> B{A database invariant?}
  B -->|Yes| C[Use a constraint, a compare-and-set,<br/>or a transaction with a row or advisory lock]
  B -->|No| D{Callers in one JS process only?}
  D -->|Yes| E[memoryStore: mutex, semaphore or readWrite]
  D -->|No| F{Processes on one machine only?}
  F -->|Yes| G[fileStore]
  F -->|No| H{Does your work run inside a transaction you already have?}
  H -->|Yes| I[pgTransaction: the lock ends with your COMMIT]
  H -->|No| J{Can the protected resource check a fence<br/>or take an idempotency key?}
  J -->|Yes| K[pgLease or redisStore, and pass the fence<br/>to the resource: safe even after a pause]
  J -->|No| L[pgSession, pgLease or redisStore:<br/>the lock is cooperative, so know what an overlap costs]
```

Rules of thumb:

- One job at a time across replicas, with Postgres: `pgSession` (the lock dies with the connection) or `pgLease` (a fence, and it lasts a lease).
- At most N at a time (an API quota, a worker pool): `semaphore`.
- Many readers or one writer: `readWrite`.
- One leader among replicas: `mutex(key).lead(fn)` on a lease store.

## The verbs

Every lock handle has the same four verbs. `mutex`, `semaphore` and `readWrite` differ only in what they exclude.

| Verb                   | What it does                                                                | Result                                                                          |
| ---------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `tryRun(fn, opts?)`    | One attempt. Runs `fn` if the lock is free, releases after.                 | the value of `fn`, or `LockHeld`                                                |
| `run(fn, opts?)`       | Waits up to `wait`, or until `signal` aborts. Runs `fn`, releases after.    | the value of `fn`, or `LockHeld` when still busy after `wait`; returns `LockAborted` |
| `tryAcquire(opts?)`    | One attempt. You release yourself.                                          | a `Guard`, or `LockHeld`                                                        |
| `acquire(opts?)`       | Waits like `run`. You release yourself.                                     | a `Guard`, or `LockHeld` when still busy after `wait`; returns `LockAborted`         |
| `lead(fn, { signal })` | Campaigns until `signal` aborts. Runs `fn` while leader. Lease stores only. | settles when `signal` aborts                                                    |

Call options:

| Option        | Applies to       | Meaning                                                                                                                                                                                                                                                   |
| ------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wait`        | `run`, `acquire` | How long to wait. Optional on a process-scope store, where no `wait` means wait forever. On any other scope you must pass `wait` or `signal` (the types enforce it).                                                                                      |
| `signal`      | all              | Aborts the wait. On `tryRun` and `tryAcquire` it aborts the attempt, and they return `LockAborted` if the signal is already aborted or aborts during the store call. A caller's signal also aborts `ctx.signal`, with the caller's reason (not a `LockError`). |
| `holdAtLeast` | all              | Keep the lock at least this long after it was taken, even if `fn` is quicker. Closes the gap where a replica with a slow clock reruns a sub-second job. `run` resolves after the release, so after the hold.                                              |
| `onLost`      | all              | `'abort'` (default) or `'ignore'`. What `run` does when the lock was lost but `fn` returned. See [failure behaviour](#failure-behaviour).                                                                                                                 |
| `weight`      | semaphore only   | Permits to take. A positive integer up to the limit. Default 1.                                                                                                                                                                                           |

A duration is a number of milliseconds, or a string with the unit `ms`, `s`, `m` or `h`: `'250ms'`, `'5s'`, `'2m'`, `'1h'`. There are no days or weeks on purpose.

### Mutex

```ts
import { isFailure } from '@arki/failure';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import { createLocks, LockHeld } from '@arki/lock';
import { pgSession } from '@arki/lock/pg';

const pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
const db = drizzle({ client: pool });
const locks = createLocks({ store: pgSession(db), namespace: 'billing' });

// Skip if another replica is already running it.
const outcome = await locks.mutex('nightly-report').tryRun(async () => {
  return 'done';
});
if (LockHeld.is(outcome)) console.info('another replica has it');

// Wait up to 5 seconds. Returns LockHeld if it never frees.
const total = await locks.mutex('close-books').run(async () => 42, { wait: '5s' });
if (LockHeld.is(total)) console.info(total.remediation, total.data.waitedMs);

// Hold the guard yourself. `await using` releases at the end of the block.
const guard = await locks.mutex('export').acquire({ wait: '5s' });
if (!isFailure(guard)) {
  await using held = guard;
  console.info(held.held, held.key.name);
}
```

A guard has `key`, `signal`, `held`, `fence` and `release()`. On a lease store it also has `expiresAt` and `extend()`. `held` turns false when the lock is released, lost, or when the local deadline passes, even before any timer fires. `release()` is safe to call twice and checks the owner. `extend()` returns `LockLost` for lost ownership and `LockStoreFailure` for a failed manual renewal. Background renewal retries transient store failures until its existing deadline.

### Semaphore

A semaphore lets up to `limit` callers in at once. A call can take more than one permit with `weight`.

```ts
import { createLocks, LockHeld } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';

const locks = createLocks({ store: memoryStore(), namespace: 'media' });
const transcoders = locks.semaphore('transcode', { limit: 4 });

await transcoders.run(async () => 'small job'); // takes 1 of 4
await transcoders.run(async () => 'big job', { weight: 3 }); // takes 3 of 4
const maybe = await transcoders.tryRun(async () => 'try', { weight: 2 });
console.info(LockHeld.is(maybe));
```

- `limit` and `weight` are positive integers up to 2^31-1. Anything else is a `config` error.
- The store checks `limit` only while the key has live holders. Once the key is empty, a new limit is accepted. A bad deploy cannot wedge a key.
- Only a semaphore call takes `weight`.

### Read/write lock

Many readers, or one writer. `readWrite(key)` has a `read` side and a `write` side. Each side has the four verbs.

```ts
import { createLocks } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';

const locks = createLocks({ store: memoryStore(), namespace: 'cache' });
const index = locks.readWrite('search-index');

const hits = await index.read.run(async () => ['a', 'b']);
await index.write.run(async () => {
  // No reader and no other writer is inside.
});
console.info(hits);
```

- There is no automatic read-to-write upgrade. Two upgraders would deadlock. Release the read, then take the write.
- Only the memory store lets a waiting writer stop new readers (`writerPreference`). On Postgres and Redis a steady stream of readers can starve a writer.

### One name, three locks

`mutex('a')`, `semaphore('a', ...)` and `readWrite('a')` never block each other. Each family has its own key tag (see [Key encoding](./docs/stores.md#key-encoding)).

### Leader election: `lead`

`lead` exists only on handles of a lease store. It runs `fn` while this process is the leader.

```ts
import type { LeaseDb } from '@arki/lock/pg/lease';
import { createLocks } from '@arki/lock';
import { ensureLockTable, pgLease } from '@arki/lock/pg/lease';

declare const db: LeaseDb;
await ensureLockTable(db);
const locks = createLocks({ store: pgLease(db, { ttl: '30s' }), namespace: 'billing' });

const shutdown = new AbortController();
void locks.mutex('leader').lead(
  async ({ signal, fence }) => {
    console.info('leading with fence', fence);
    await new Promise<void>(resolve => {
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  },
  { signal: shutdown.signal },
);
// later: shutdown.abort() steps down and stops campaigning
```

- `fn` should run for as long as it wants to lead. Returning from `fn` steps down.
- After any term, the old leader waits one full beat (`ttl / 3`) before it campaigns again.
- `fn` must honour its `signal`. The signal aborts no later than the local deadline, or earlier when a renewal is refused. The deadline is counted from the time the request was sent, so it is never after the store's expiry, unless your event loop stalls (the timer is late then).
- A second `fn` never starts while the first still runs.
- `lead` never rejects. An error thrown by `fn` is logged and swallowed, and the loop campaigns again after one beat. Without a `signal` it campaigns forever.
- `locks.counters` has `leadAcquired` and `leadLost`.

## Stores and guarantees

A store is a small object that declares what it promises. The handle types follow those promises, so a method a store cannot back does not exist on the handle.

| Store | Who it keeps apart | Lasts until | Fence |
| --- | --- | --- | --- |
| `memoryStore` | Callers in one process. | Release. | Per process. |
| `fileStore` | Processes on one machine. | Release or a crash. | None. |
| `pgSession` | Anything using the same database. | Release, or the connection ends. | None. |
| `pgTransaction` | Anything using the same database. | Your `COMMIT` or `ROLLBACK`. | None. |
| `pgLease`, `sqliteLease` | Anything using the same database. | Release, or the lease expires. | Durable. |
| `redisStore` | Anything using the same Redis. | Release, or the lease expires. | Best effort. |

A **lease** expires on its own, so the manager renews it every `ttl / 3`. A **fence** is a number that only grows (see [Using the fence](#using-the-fence)). Every field, each store's options and the key rules are in [docs/stores.md](./docs/stores.md). The rolling-deploy option `legacyKeys` is there too.

## Using the fence

A fence is a number that only grows. Hand it to the thing you protect, and let that thing refuse an older number. Then a paused process that wakes up after its lease expired cannot overwrite newer work.

```ts
import { sql } from 'drizzle-orm';

import type { LeaseDb } from '@arki/lock/pg/lease';
import { createLocks } from '@arki/lock';
import { pgLease } from '@arki/lock/pg/lease';

declare const db: LeaseDb;
const locks = createLocks({ store: pgLease(db, { ttl: '30s' }), namespace: 'billing' });

await locks.mutex('report').run(
  async ({ signal, fence }) => {
    signal.throwIfAborted();
    // The check and the write are ONE statement. A separate read would race.
    await db.execute(
      sql`UPDATE reports SET body = 'x', fence = ${fence.toString()}::bigint
          WHERE id = 1 AND fence <= ${fence.toString()}::bigint`,
    );
  },
  { wait: '10s' },
);
```

## Dot integration

`@arki/lock/dot` is a unit for [`@arki/dot`](https://www.npmjs.com/package/@arki/dot). It builds the store at boot, hands the typed `Locks` to features, and closes the store when the app stops.

```ts skip="needs @arki/schedule, a Postgres pool and DATABASE_URL"
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import type { LeaseDb } from '@arki/lock/pg/lease';
import type { Locker } from '@arki/schedule';
import { defineFeature } from '@arki/dot/feature';
import { defineApp, infra, service } from '@arki/dot/unit';
import { locks } from '@arki/lock/dot';
import { pgLease } from '@arki/lock/pg/lease';
import { schedule, schedules } from '@arki/schedule/dot';

// Your database, as a Dot service named `db`.
const database = infra({
  name: 'database',
  provides: { db: (): LeaseDb => drizzle({ client: new Pool({ connectionString: process.env['DATABASE_URL'] }) }) },
});

// A feature asks for the `locks` service, and for locks on its schedules.
const billingCore = defineFeature('billing').needs({ locks: service<Locker>() });
const billing = billingCore.entrypoints(
  schedules(billingCore, [
    // lock: true  -> the key is the schedule name, held at least 1 s
    { name: 'send-invoices', cron: '*/5 * * * *', lock: true, handler: () => 'sent' },
    // a string shares one key, so two jobs exclude each other
    { name: 'close-books', cron: '0 3 * * *', lock: 'ledger', handler: () => 'closed' },
    // the object form sets the key and the minimum hold
    { name: 'quick', every: '1m', lock: { key: 'quick', holdAtLeast: 0 }, handler: () => 'ok' },
  ]),
);

export const app = defineApp('billing')
  .infra(database)
  .infra(
    locks({
      namespace: 'billing',
      needs: { db: service<LeaseDb>() },
      store: ({ db }) => pgLease(db, { ttl: '30s' }),
      // allowProcessScope: true, // only for an app that runs one replica
    }),
  )
  .features([billing])
  .entrypoints(schedule({}));
```

- **`allowProcessScope`.** `locks()` refuses a process-scope store (such as `memoryStore`) when `NODE_ENV` is `production`, because every replica would then run every job. The boot fails with a `DotLifecycleError` whose `cause` is a `LockError{code:'config'}`. Set `allowProcessScope: true` only for an app that runs one replica.
- **`holdAtLeast` defaults to 1 s on a schedule.** `lock: true` and `lock: 'key'` keep the key at least 1 s after the job started. A job that ends in 10 ms would otherwise free the key at once, and a replica whose clock is a little behind would start the same tick again. `holdAtLeast: 0` turns it off. Because the hold counts, `trigger()` and the shutdown drain wait for the release, so a locked run takes at least 1 s.
- **The handler's second argument has `run.lock`.** It is `{ signal, fence }`. Pass `signal` to long work.
- **Counters on the schedule runtime**: `lockContention` (the lock was held elsewhere), `lockFailures` (the store failed) and `lockLost`. A failed release is in `locks.counters.releaseErrors` instead.
- **`dot explain`** shows `lock <key>` for each locked schedule, and `NO LOCK` for one that runs on every replica. **`dot doctor`** shows the full line after boot: `lock <ns>:<key>  [<store> · <kind> · <scope> · crash→<bound> · fence <level> · hold≥1s]`.
- Shutdown order is: stop schedules, drain running callbacks, release locks, dispose the store.

## Production checklist

Read this before you ship a lock to production.

- **Use a shared store.** A process-scope store keeps only this process apart. With more than one replica, use `pgSession`, `pgLease` or `redisStore`.
- **Run the conformance suite against your real server.** Call `describeStoreContract` with `concurrent` on in CI, against the same server version you run in production. A mock cannot show you a race.
- **Write the key yourself.** Name keys on purpose, with a namespace per app. Do not derive a key from a class or function name. A rename or a minifier would change it, and two versions would stop excluding each other.
- **Set `ttl` above a store round trip and above the longest event-loop stall.** A lease renews every `ttl / 3`. If a renewal is late by more than two thirds of a `ttl`, the lease can expire while the process is alive. The floor is 1 s. Something like 30 s is common.
- **Set `storeTimeout` above the slowest healthy answer.** Too low, and healthy calls turn into `store` errors.
- **Missed ticks are not caught up.** A lock does not make up for a job that did not run. Write jobs that do what is due now, not what one tick means.
- **Pass `signal` downstream.** The signal aborts when the lock is lost. Give it to `fetch`, to queries and to child work, so they stop.
- **Fence irreversible writes.** For a write you cannot undo, put the fence in the same statement as the write (see [Using the fence](#using-the-fence)). Without a fence, a process that paused longer than its lease can still write after another process took over.
- **Alert on `lost`.** Watch for `LockLost` and for `lockLost` on schedules. Frequent loss means your `ttl` is too short or your event loop stalls.
- **Alert on `releaseErrors`.** It stays at zero when things are healthy.
- **Shut down in this order:** stop new work, drain running callbacks, release locks, dispose the store. The Dot unit does this for you.
- **Redis:** turn on persistence if you want locks to survive a restart, and set `maxmemory-policy noeviction`. A Redis restart or failover can lose locks and reset the best-effort fence.
- **Postgres pool size:** one short statement for each renewal of each held lock, plus one for each tick. With `pgSession`, each held lock pins a connection, so size the pool for jobs plus locks.
- **Run NTP** on every host. `fileStore` trusts the host clock. Lease stores that use the store's clock are not affected by skew between your processes.

## Observability

Spans (OpenTelemetry API only, tracer `@arki/lock`; nothing is exported until the app configures an SDK):

| Span | When | Attributes |
| --- | --- | --- |
| `lock.run`, `lock.try_run` | each manager `run` / `tryRun`, from the wait to the release | `failure.code` on failure |
| `lock.acquire`, `lock.try_acquire` | each manual `acquire` / `tryAcquire` | `failure.code` on failure |
| `lock.extend`, `lock.release` | each guard `extend` / `release` | `failure.code` on failure |
| `lock.lead` | each `lead(...)` leadership loop | `failure.code` on failure |
| `lock.store.acquire`, `lock.store.release`, `lock.store.extend` | each backend call of the Postgres, lease, SQLite, Redis and file stores | `failure.code` on failure |
| `lock.store.waitFor`, `lock.store.dispose`, `lock.store.ddl` | each backend wait, store close and table setup (where the store has one) | `failure.code` on failure |

`lock.held` (409) is an answer: it sets `failure.code` and leaves the status unset. Only a fault (5xx) or a throw sets error status. Spans start under the active context: in a Dot app, a lock a usecase takes nests under the `feature.<feature>.<usecase>` span. No span carries a key, token, fence or callback payload.

Metrics: `lock.operations` (counter; `operation`, `outcome`: `success`, `held`, `failure` or `defect`).

Not instrumented: the memory store and key functions — in-process maps and pure computation, with no backend call to wait on.

## Failure behaviour

A bug or bad setup throws a `LockError` (for example a bad key). An expected problem comes back as a failure value. You match one with its `.is` or with `isFailure` from `@arki/failure`. `lock.held` is the normal "someone else has it" answer, not an error.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `LockHeld` | `lock.held` | Another caller holds the lock. | Skip, or retry later. |
| `LockAborted` | `lock.aborted` | Your `signal` aborted before the callback ran. | Stop. Nothing ran. |
| `LockStoreFailure` | `lock.store` | The backend failed. `data.outcome` says `not-acquired` or `unknown`. | Retry if `not-acquired`. If `unknown`, check the work before you retry. |
| `LockLost` | `lock.lost` | Ownership ended while your work ran. | Check what the work did before you run it again. |
| `LockReleaseFailed` | `lock.release` | The release could not be confirmed. | Treat ownership as unknown. A lease ends on its own. |
| `RandomSourceUnavailable` | `contracts.random_source_unavailable` | The device has no secure random source. | Install `react-native-get-random-values` on React Native. No lock was taken. |
| `UnexpectedDefect` | `failure.unexpected_defect` | Your callback threw. The cause is kept private. | Fix the callback. |
| `LockError` (thrown) | `ARKI_LOCK_E006` (`config`) | Bad setup: an empty key, a `ttl` under 1 s, a bad `limit` or `weight`. | Fix the call. |
| `LockError` (thrown) | `ARKI_LOCK_E007` (`unsupported`) | A call the store cannot back. | Pick a store that has that guarantee. |
| `LockError` (thrown) | `ARKI_LOCK_E008` (`contract`) | A store you test with `@arki/lock/testing` broke a guarantee. | Fix the store, or declare less in its `guarantees`. |

The thrown ids `ARKI_LOCK_E002` to `E005` name the same situations as the returned rows above. They are never renumbered. The fine print (cleanup, release errors, timeouts) is in [docs/failure-details.md](./docs/failure-details.md). A callback that completed keeps its result even when the release is unconfirmed.

```ts
import { isFailure } from '@arki/failure';
import { createLocks, LockLost } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';

const locks = createLocks({ store: memoryStore(), namespace: 'billing' });
const result = await locks.mutex('payout').tryRun(() => 'paid');
if (LockLost.is(result)) {
  // Reconcile effects before another payout attempt.
} else if (isFailure(result)) {
  // Handle the canonical outcome at the application boundary.
}
```

## Limits

- **A lock keeps jobs apart; it does not make a write safe.** Take a lease of 30 s and pause the process for 40 s. The lease has ended, another process holds the lock, and your late write still lands unless the resource checks the fence.
- **Memory locks are per process.** `memoryStore` does not coordinate two replicas.
- **`pgTransaction` acquire has no timer.** A silent connection can hang it. The other stores are bounded by `storeTimeout` (default `'10s'`).
- **Leases last at least 1 s.** A `ttl` below `'1s'` throws `config` (`ARKI_LOCK_E006`).
- **Families do not share a key space.** `mutex('a')`, `semaphore('a', ...)` and `readWrite('a')` never block each other.
- **A key is never empty.** The empty key is the smallest bad input:

```ts run expect
import { createLocks, LOCK_ERROR_CODES, LockError } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';

const locks = createLocks({ store: memoryStore(), namespace: 'billing' });

try {
  locks.mutex('');
  throw new Error('expected an empty key to be refused');
} catch (error) {
  if (!(error instanceof LockError) || error.code !== 'config') throw error;
  console.log(error.errorCode === LOCK_ERROR_CODES.config);
}
```

```text
true
```

## Public imports

| Import | What it holds |
| --- | --- |
| `@arki/lock` | `createLocks`, the failure values and the types. |
| `@arki/lock/memory` | The in-process store. |
| `@arki/lock/pg` | Postgres advisory-lock stores that end with a connection or transaction. |
| `@arki/lock/pg/lease` | The Postgres lease store and its table setup. |
| `@arki/lock/sqlite` | The SQLite lease store. |
| `@arki/lock/redis` | The Redis lease store. |
| `@arki/lock/file` | The file store for processes on one machine. |
| `@arki/lock/dot` | The `locks()` unit for `@arki/dot`. |
| `@arki/lock/testing` | Test helpers and the store conformance suite (needs `vitest` and `fast-check`). |
| `@arki/lock/zod` | The schemas for keys, owner tokens, fences and stored lock data. |

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks, step by step.
- [Writing a store](./docs/writing-a-store.md) and [testing a multi-replica job](./docs/testing-multi-replica.md).
- [Failure details](./docs/failure-details.md), [design notes](./docs/design-notes.md), [runtimes](./docs/runtimes.md) and [benchmarks](./docs/benchmarks.md).
- [llms.txt](./llms.txt): the map for agents.
- [CHANGELOG](./CHANGELOG.md).

## Support

Report bugs and ask questions at <https://github.com/arki-labs/arki/issues>.

## License

MIT
