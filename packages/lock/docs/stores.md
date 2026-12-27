# Stores and guarantees

A store is a small object with `acquire`, `release` and, for leases, `extend`. It also declares a `guarantees` object. The types of every handle come from it.

| Field              | Values                                       | Meaning                                                                                                                                  |
| ------------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`             | `hold`, `lease`                              | A **hold** lasts as long as a connection or a transaction. A **lease** lasts until it expires, so the manager renews it every `ttl / 3`. |
| `scope`            | `process`, `host`, `cluster`                 | Who is kept apart: callers in this process, processes on this machine, or processes anywhere.                                            |
| `wait`             | `native`, `wake`, `poll`, `none`             | How a blocked caller waits: inside the store, woken by a signal, by polling, or `none` (the store cannot wait; callers only try once).   |
| `shared`           | boolean                                      | `readWrite()` exists.                                                                                                                    |
| `permits`          | boolean                                      | `semaphore()` exists.                                                                                                                    |
| `fence`            | `durable`, `best-effort`, `process`, `false` | How reliable the fencing token is. `false` means none, and `fence` is `undefined`.                                                       |
| `releasedOnCrash`  | `immediate`, `after-ttl`                     | How long a crashed holder keeps the lock.                                                                                                |
| `clock`            | `store`, `host`, `none`                      | Whose clock decides expiry.                                                                                                              |
| `poolerSafe`       | boolean                                      | Works behind a connection pooler.                                                                                                        |
| `releasedBy`       | `'transaction'` or absent                    | The lock ends with the caller's transaction, so a guard has no `release`.                                                                |
| `writerPreference` | boolean or absent                            | A waiting writer stops new readers.                                                                                                      |

The values each store declares today:

| Factory                       | kind  | scope   | wait                        | readWrite               | semaphore | fence       | released on crash       | clock | runtimes                         |
| ----------------------------- | ----- | ------- | --------------------------- | ----------------------- | --------- | ----------- | ----------------------- | ----- | -------------------------------- |
| `memoryStore()`               | hold  | process | wake                        | yes (writer preference) | yes       | process     | immediate               | none  | node, bun, deno, browser, hermes |
| `pgSession(db)`               | hold  | cluster | native                      | yes                     | no        | none        | immediate               | none  | node, bun, deno                  |
| `pgTransaction(tx)`           | hold  | cluster | native                      | yes                     | no        | none        | immediate (on rollback) | none  | node, bun, deno                  |
| `pgLease(db, { ttl })`        | lease | cluster | poll, or wake with `listen` | no                      | yes       | durable     | after ttl               | store | node, bun, deno                  |
| `sqliteLease(db, { ttl })`    | lease | cluster | poll                        | no                      | yes       | durable     | after ttl               | store | node, bun, deno                  |
| `redisStore(client, { ttl })` | lease | cluster | wake, or poll               | yes                     | yes       | best-effort | after ttl               | store | node, bun, deno                  |
| `fileStore(dir)`              | lease | host    | poll                        | no                      | no        | none        | after `stale`           | host  | node, bun, deno                  |

`pgTransaction` also declares `releasedBy: 'transaction'`. `redisStore` reports `wait: 'poll'` once its pub/sub channel has failed or was switched off.

Each store's entry also exports its guarantees as a value, for tests: `memoryGuarantees`, `pgSessionGuarantees`, `pgTransactionGuarantees`, `pgLeasePollGuarantees`, `pgLeaseWakeGuarantees`, `sqliteLeaseGuarantees`, `redisGuarantees` (with `wait: 'wake'`) and `fileGuarantees`.

What the words cost you:

- **Fence `durable`**: the number only grows, even across restarts of every process. Safe to compare in a database.
- **Fence `best-effort`** (Redis): it grows with an `INCR`, but a Redis restart or failover can reset it.
- **Fence `process`** (memory): it grows inside this process only.
- **Fence none**: the store gives no token. Lean on the other lines of the [checklist](#production-checklist).
- **Hold stores** need no `ttl`. The lock ends when its connection or transaction ends.
- **Lease stores** need a `ttl` on the store itself (`pgLease(db, { ttl })`). The floor is 1 s. The manager renews every `ttl / 3`.

### `memoryStore`

For one process, and for tests. A release hands the lock straight to the first waiter in line (first in, first out), so a contended lock does not wake every waiter.

- Nested reads of one key deadlock while a writer waits. That is the price of writer preference.
- There is no queue reservation for heavy semaphore waiters: a big `weight` can wait behind a stream of small ones.
- It does not detect a callback that locks its own key again. That callback waits for itself.
- `peek(key)` shows the holder of a key, for tests and debugging.

### `pgSession` and `pgTransaction`

Both use Postgres advisory locks. A key becomes two signed 32-bit integers (see [Key encoding](#key-encoding)).

`pgSession(db)` needs a `db` with `transaction(cb)`: a Drizzle database on node-postgres, postgres.js or PGlite works.

- **How it works.** Each held lock owns one open transaction on one pooled connection. The lock is a transaction-level advisory lock, so ending the transaction (release, crash, dead connection) frees it. No unlock statement can fail and leave the lock behind.
- **The keep-alive beat.** While a lock is held, the pinned connection runs a short `pg_sleep` in a loop. If the connection dies, that query fails and the guard learns the lock is lost. The first beat is 1 ms, and each next beat doubles up to 200 ms. A release has to wait for the beat in flight, so a short hold ends in a few milliseconds, not a whole long beat. A beat that does not answer in 5 s counts as a silent network, and the hold is reported lost.
- **Server timeouts are switched off on that transaction only.** `pgSession` turns off `idle_in_transaction_session_timeout`, `statement_timeout` and (Postgres 17) `transaction_timeout` inside its own pinned transaction. Your other queries keep their settings.
- **Pool size.** Each held lock and each waiter pins one connection. Size the pool for your jobs plus your locks.
- **Error events.** Attach `pool.on('error', handler)` and also `pool.on('connect', client => client.on('error', handler))`. node-postgres emits `error` on a checked-out client whose backend was terminated. A lock store cannot attach that listener for you.
- **PGlite and in-process databases.** Use `pgSession(db, { keepAlive: false })`. There is no connection to lose, and a beat would block the thread. Grants then have no `lost`. PGlite advisory locks are local to the process, so it can check the SQL shape but not exclusion between replicas.
- **Behind PgBouncer.** It works: the lock and its transaction stay on one server connection.

`pgTransaction(tx)` takes the lock inside a transaction you already have.

- The lock lasts until your `COMMIT` or `ROLLBACK`. A guard has no `release`; the types leave the method off.
- It is re-entrant inside one transaction (advisory locks belong to a session). Exclusion is between transactions. A read then a write of the same key in one transaction is granted.
- A `ROLLBACK TO SAVEPOINT` taken before the acquire does release the lock.
- An aborted wait returns only after the store is done with your transaction (at most 1 s).
- `legacyKeys` applies to mutexes only.

### `pgLease`

A lease row in a table, with a fence that never goes backwards. Time comes from the database clock (`clock_timestamp()`, never `now()`, which is the start of your transaction).

```ts
import type { LeaseDb } from '@arki/lock/pg/lease';
import { createLocks } from '@arki/lock';
import { ensureLockTable, pgLease } from '@arki/lock/pg/lease';

declare const db: LeaseDb;
await ensureLockTable(db, 'app.locks'); // same table name as the store below; safe to call on every boot, from every replica at once
const locks = createLocks({ store: pgLease(db, { ttl: '30s', table: 'app.locks' }), namespace: 'billing' });
console.info(locks.store.guarantees.fence); // 'durable'
```

- `ensureLockTable(db)` creates the table. Or copy `LEASE_TABLE_SQL` (or `leaseTableSql('name')`) into your own migration. The default table is `arki_lock`.
- Pass an autocommit pool or database, never a transaction handle. A rollback would undo an acquire and give the same fence out twice. The first acquire checks this and throws `config`.
- Release keeps the row (`token = NULL`). If it deleted the row, the fence would start again at 1.
- `wait` is `'poll'` unless you give `listen: () => pool.connect()`. With `listen`, waiters wake on release through `LISTEN`/`NOTIFY`. `listen` must be a direct connection: `LISTEN` hears nothing through PgBouncer in transaction mode. In a Dot app, `listen: () => services.sessionPool.connect()` gives one (`@arki/db`, hosted Postgres).
- A semaphore key is one row. Its holders live in a `holders jsonb` column on that row. `ensureLockTable` adds the column only when it is missing, so a boot does not take an `ACCESS EXCLUSIVE` lock.

### `sqliteLease`

The `pgLease` model on SQLite: a lease row in a table, with a fence that never goes backwards. Time comes from SQLite's clock, in milliseconds.

```ts
import type { SqliteLeaseDb } from '@arki/lock/sqlite';
import { createLocks } from '@arki/lock';
import { ensureLockTable, sqliteLease } from '@arki/lock/sqlite';

// In an app: `createLibsqlDb({ url: 'file:app.db', relations }).db` from `@arki/db/libsql`, passed as it is.
declare const db: SqliteLeaseDb;
await ensureLockTable(db); // safe to call on every boot
const locks = createLocks({ store: sqliteLease(db, { ttl: '30s' }), namespace: 'billing' });
console.info(locks.store.guarantees.wait); // 'poll'
```

- Pass the `db` from `createLibsqlDb`. Lock statements then take their turn in its write queue with the app's own writes. Pass the database, never a transaction handle: a rollback would undo an acquire. Unlike `pgLease`, this is not checked.
- `ensureLockTable(db)` creates the table. Or copy `LEASE_TABLE_SQL` (or `leaseTableSql('name')`) into your own migration. The default table is `arki_lock`. Times are integer milliseconds; semaphore holders are a JSON `text` column.
- Release keeps the row (`token = NULL`), so the fence never starts again at 1.
- **Waiters poll.** There is no wake-up on release. A blocked caller retries with backoff (50 ms to 1 s), so it notices a freed key up to about a second late.
- **One writer per file.** When another process holds SQLite's write lock, a statement fails with `SQLITE_BUSY` and nothing ran. An acquire reads that as "held right now" and the manager tries again. A renewal that meets it is retried until the deadline. A release that meets it is reported as a release error, and the key frees after `ttl`.
- Every process opens the same file on a local disk. SQLite's locks are not reliable over a network file system. A libSQL server (Turso) also works; then every client of that server is kept apart.
- Needs SQLite 3.42 or newer (`unixepoch('subsec')`). libSQL has it.

### `redisStore`

```ts
import { Redis } from 'ioredis';

import { createLocks } from '@arki/lock';
import { redisStore } from '@arki/lock/redis';

const client = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379');
const locks = createLocks({ store: redisStore(client, { ttl: '30s' }), namespace: 'billing' });
console.info(locks.store.guarantees.wait);
```

- Waiters wake through pub/sub on a second connection by default. `{ wake: 'poll' }` uses no second connection.
- Use an eviction policy that never evicts lock keys: `maxmemory-policy noeviction`. If Redis evicts a lock key, two owners are possible.
- Keys use the hash tag `{<encoded key>}`, so every Redis key of one lock lives in one cluster slot. A `}` in a namespace or name shortens the hash tag, which puts many names in one hot slot. Avoid `}`.
- Fence counters never expire. There is one per lock name and primitive that you have ever used.
- A semaphore and a read/write lock share that lock's hash tag, so all Redis keys of one lock sit in one slot. ioredis `keyPrefix` works; the wake channel is passed to the script as an argument.
- There is no quorum across independent Redis nodes. See [Design notes](./design-notes.md).

### `fileStore`

For several processes on one machine, with no database.

```ts
import { createLocks } from '@arki/lock';
import { fileStore } from '@arki/lock/file';

const locks = createLocks({
  store: fileStore('/var/run/myapp/locks', { stale: 10_000 }),
  namespace: 'backup',
});
console.info(locks.store.guarantees.scope); // 'host'
```

- A lock is a directory with an owner file. The manager's renewal (every `stale / 3`, a touch of the file's mtime) is the heartbeat. There is no `update` option. `stale` is the lease length (default 10 s).
- It relies on POSIX `rename` semantics. Windows is untested.
- `clock: 'host'`: a wall-clock jump forward by more than `stale` makes every live lock look stale. Run NTP, and do not step the clock.
- The least safe `stale` depends on the file system's mtime resolution: at least 2 s on file systems with 1 s mtimes (HFS+, ext3), at least 4 s on FAT. The default 10 s is safe everywhere.
- Leftover `.tmp-*`, `.dead-*` and stepped-past guard directories from crashed processes are never swept. Their names are unique, so they never block anyone. They only pile up.
- There is no fence. A renewal that lands about two thirds of a lease late can touch a successor's lock: the old owner's lease ran out, a new owner took the directory, and the late touch refreshes the new owner's file.

## Rolling deploy: `legacyKeys`

`pgSession` and `pgTransaction` normally lock the pair of 32-bit integers from [Key encoding](#key-encoding). If your code already takes advisory locks with `hashtext('<namespace>:<name>')`, that is a different key space. The two spaces do not exclude each other.

`legacyKeys: true` makes `@arki/lock` lock `hashtext('<namespace>:<name>')` too, so old and new replicas keep excluding each other while you roll out.

```ts
import type { LockableDb } from '@arki/lock/pg';
import { createLocks } from '@arki/lock';
import { pgSession } from '@arki/lock/pg';

declare const db: LockableDb;
// Step 1: roll out the new package with legacyKeys. Old and new replicas now share one key space.
const locks = createLocks({ store: pgSession(db, { legacyKeys: true }), namespace: 'billing' });
console.info(locks.store.name);
```

The recipe:

1. Ship the new code with `legacyKeys: true`. Use the same `namespace` and name that your old code hashed.
2. Once no old replica runs, you may stay on legacy keys for good. It costs nothing.
3. To move to the default key space, every replica must switch at the same time. A rolling deploy of that change has a window where old and new replicas do not exclude each other. Either stop the old replicas before you start the new ones, or do it only for jobs that are safe to overlap once.
4. `legacyKeys` is mutex-only. Semaphores and read/write locks always use the default space.

## Key encoding

A key is `(namespace, name)`. It is encoded so that two different pairs can never collide, the way `` `${ns}:${name}` `` can (`('a:b', 'c')` against `('a', 'b:c')`).

```text
mutex      1:<len>:<namespace>:<len>:<name>
semaphore  1s:<len>:<namespace>:<len>:<name>
readWrite  1rw:<len>:<namespace>:<len>:<name>
```

- `<len>` is the UTF-8 byte length of the part that follows it.
- A namespace or name is non-empty, at most 512 UTF-8 bytes, and has no lone surrogates. Keys are case-sensitive and Unicode-exact. Anything else is a `config` error.
- The tag is part of the encoding, so `mutex('a')`, `semaphore('a', ...)` and `readWrite('a')` are three separate locks on every store.
- `@arki/lock` hashes the encoded text in TypeScript with FNV-1a (64-bit) over its UTF-8 bytes. The two signed 32-bit halves, high then low, are the arguments of `pg_advisory_xact_lock(int4, int4)` (and the `try` and `shared` variants). You can see them as `classid` and `objid` in `pg_locks`.
- The hash is pure TypeScript, so it runs on every runtime, Hermes included.

**These values are published and will not change.** If one moved, two replicas on different versions would stop excluding each other. They come from `src/key.test.ts`.

| Kind      | Namespace    | Name                   | Encoded                                   | Digest (hex)       | `hi`        | `lo`        |
| --------- | ------------ | ---------------------- | ----------------------------------------- | ------------------ | ----------- | ----------- |
| mutex     | `a`          | `b`                    | `1:1:a:1:b`                               | `27e5fb35a8202ebd` | 669383477   | -1474285891 |
| mutex     | `a:b`        | `c`                    | `1:3:a:b:1:c`                             | `740048a6956bced8` | 1946175654  | -1788096808 |
| mutex     | `a`          | `b:c`                  | `1:1:a:3:b:c`                             | `97e26ae3cf85e34c` | -1746769181 | -813309108  |
| mutex     | `mailing`    | `send-digest`          | `1:7:mailing:11:send-digest`              | `48e569b582cd78df` | 1222994357  | -2100463393 |
| mutex     | `kapodopera` | `tracking:usr_1:cnt_2` | `1:10:kapodopera:20:tracking:usr_1:cnt_2` | `659787ce2c15fbf2` | 1704429518  | 739638258   |
| mutex     | `ns`         | `héllo wörld`          | `1:2:ns:13:héllo wörld`                   | `eaac57ef151cc82e` | -357804049  | 354207790   |
| mutex     | `ns`         | `日本語🔒`             | `1:2:ns:13:日本語🔒`                      | `3df2654d8d0ea9f0` | 1039295821  | -1928418832 |
| semaphore | `a`          | `b`                    | `1s:1:a:1:b`                              | `cf03467b858898fc` | -821868933  | -2054645508 |
| semaphore | `mailing`    | `send-digest`          | `1s:7:mailing:11:send-digest`             | `0726b03eccef97fc` | 119975998   | -856713220  |
| readWrite | `a`          | `b`                    | `1rw:1:a:1:b`                             | `fd3d1d9f7a5ca1b2` | -46326369   | 2052891058  |
| readWrite | `mailing`    | `send-digest`          | `1rw:7:mailing:11:send-digest`            | `e5ca6401ca9c0e16` | -439720959  | -895742442  |

Redis uses the encoded text inside a hash tag, as `{1:1:a:1:b}`. `fileStore` names its lock directory from a readable part of the name plus a SHA-256 of the encoded key.
