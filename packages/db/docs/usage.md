# Usage

Connect, close, run an embedded database, make ids and columns.

Contents:

  - [Initialize a database from environment](#initialize-a-database-from-environment)
  - [Close the pool: `closeDb`](#close-the-pool-closedb)
  - [Embedded local development (PGlite)](#embedded-local-development-pglite)
  - [Projections (event sourcing read models)](#projections-event-sourcing-read-models)
  - [Branded IDs](#branded-ids)
  - [Ids declared once: `idColumns(defineId(...))`](#ids-declared-once-idcolumnsdefineid)
  - [Temporal columns](#temporal-columns)

Blocks that import `./fixture.ts` use [the docs fixture](examples/fixture.ts): a small schema (users, posts, stories, accounts, orders, invoices) on an in-memory PGlite database, seeded with a few rows. In your app those names come from your own tables, relations and database files.


### Initialize a database from environment

```ts
import { createDb } from '@arki/db/init';
import { defineRelations } from '@arki/db/orm';

import { schema } from './fixture.ts';

export const db = createDb({
  relations: defineRelations(schema, r => ({
    users: { posts: r.many.posts() },
    posts: { author: r.one.users({ from: r.posts.userId, to: r.users.id }) },
  })),
});
```

`createDb` reads `DB_URL` and the pool tuning vars (`DB_POOL_MIN`, `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT`, `DB_POOL_CONNECTION_TIMEOUT`, `DB_STATEMENT_TIMEOUT`, …) from `process.env` and throws on missing `DB_URL`. Pass `url` to skip `DB_URL`, and `pool` (for example `{ max: 3 }`) to override pool settings for that one database.

### Close the pool: `closeDb`

A database from `createDb`, `initDb`, `initDbWithOptions` or the `initDb` builder (`.create(...).db`) holds a connection pool. Close it with `closeDb` at shutdown, before the Postgres server stops. A pool still open when the server stops reports `57P01` (terminating connection) as an unhandled error, which fails a test run.

```ts
import { closeDb, createDb } from '@arki/db';
import { defineRelations } from '@arki/db/orm';

import { schema } from './fixture.ts';

const db = createDb({ relations: defineRelations(schema), url: 'postgres://localhost:5432/app' });

// At shutdown (a test's afterAll, a script's last line):
await closeDb(db);
```

`closeDb` waits for in-flight queries, then closes every connection; later queries fail. A second call is a no-op that returns the first call's promise. It works on node-postgres and Bun SQL pools. A PGlite database closes through the `close` that `initDbRuntimeLocal` returns, and a Dot `db()` unit closes its pool on dispose.

### Embedded local development (PGlite)

```ts
import { initDbRuntimeLocal } from '@arki/db/runtime-local';
import { isFailure } from '@arki/failure';

import { relations } from './fixture.ts';

const local = await initDbRuntimeLocal({ dataDir: './.local/db' }, { relations });
if (!isFailure(local)) {
  const { db, pglite } = local;
  // Use db for queries; share pglite with the local queue.
  const cleanup = await local.close();
  if (isFailure(cleanup)) {
    // Reconcile cleanup before reopening the directory.
    console.error(cleanup.code);
  }
}
```

A data directory has one owner. PGlite has no lock of its own, and two handles on one directory corrupt it, so `initDbRuntimeLocal` writes `<dataDir>/.arki-owner` (the pid) before it opens PGlite:

- A second open while the first handle lives returns `DataDirInUse` with the owner's `data.pid`.
- A lock left by a process that is gone is taken over. There is no age-based takeover.
- Owned `close()` returns `undefined` after closing and releasing ownership, or `LocalRuntimeCleanupFailed`. Failed release remains retryable. Failed startup releases ownership only when resource cleanup is confirmed.
- Raw `pglite.close()` keeps PGlite's throwing foreign contract. Prefer owned `close()` for typed cleanup.
- `memory://` and `idb://` take no lock, and `node:fs` loads only for file paths.

File-backed initialization generates its nominal UUID owner ID before filesystem
mutation. Missing entropy returns `RandomSourceUnavailable`; provider defects
return `UnexpectedDefect`. Existing stored owner IDs remain readable.
See [local runtime migration](upgrades/local-runtime.md) for the exact
failure definitions and cleanup policy.

Local startup emits `db.local.init` and, for file storage, a nested
`db.local.acquire` span through the `@arki/db` tracer. Owned cleanup emits
`db.local.close` under the context active when close is called. Concurrent
close calls share one execution and span. Failures record only `failure.code`;
paths, owner IDs and private causes are excluded. The application configures
OpenTelemetry; absent or faulty instrumentation does not change the result.

`dbMigrations({ migrationsFolder })` applies pending migrations at boot. It also provides `migrations: { pending }`, the names it found pending and applied, read before applying (`pendingMigrations(db, options)` from `@arki/db/migrate` gives the same list on demand). `dot dev` prints it.

`readMigrations`, `pendingMigrations` and `migrateDb` return canonical failures;
check the result before using it or reporting completion. An unconfirmed apply
may already have changed the database. Reconcile its schema and bookkeeping
before explicitly running again. Dot stops boot on these failures. Default
`db.migrations.read`, `db.migrations.pending` and `db.migrations.apply` spans
inherit caller context and contain only canonical failure codes. See the
[migration outcome guide](upgrades/migration-outcomes.md).

### Projections (event sourcing read models)

```ts
import { initDb } from '@arki/db/builder';
import { env } from '@arki/db/env';

import { schema } from './fixture.ts';

const d = initDb.schema(schema).create({ connectionString: env.DB_URL, isDev: true });

const userProjection = d.projection
  .named('user-projection')
  .on(['UserRegistered'])
  .handle(async (events, { db, repo: _repo }) => {
    // ...
  });
```

### Branded IDs

```ts run
import { defineId } from '@arki/contracts';
import { createPrefixedId } from '@arki/db/id';
import { isFailure } from '@arki/failure';

const userId = createPrefixedId('usr_'); // 'usr_…'
const postId = defineId('post_').create();

if (isFailure(userId) || isFailure(postId)) throw new Error('This example needs Web Crypto');
if (!userId.startsWith('usr_') || !postId.startsWith('post_')) throw new Error('prefix missing');
```

### Ids declared once: `idColumns(defineId(...))`

Declare the id in `@arki/contracts` — browser-safe, so the contract and the
client can import it — and turn the same declaration into columns here. The
prefix is the one place the id kind is written; the type, the zod schema, the
generator and the columns all come from it.

```ts
import { pgTable } from 'drizzle-orm/pg-core';

import type { IdOf } from '@arki/contracts';
import { defineId } from '@arki/contracts';
// `sty_${string}`

// features/story/model/tables.ts (server)
import { idColumns } from '@arki/db/id';

// features/story/model/ids.ts (browser-safe)

export const storyId = defineId('sty_');
export type StoryId = IdOf<typeof storyId>;

const story = idColumns(storyId);
export const stories = pgTable('stories', {
  id: story.primaryColumn(), // varchar(256) PK, typed StoryId, defaults to storyId.create()
  parentId: story.optionalReference('parent_id'),
});
```

`idColumns` gives the column helpers (`primaryColumn`, `reference`,
`foreignKey`, …), and stamps the declaration's schema on every
column so `@arki/contracts/drizzle` select schemas check the prefix at
runtime. Existing prefixes stay exactly as stored: `defineId('hlgt_')` reads
the `hlgt_…` rows already there. Never value-import `@arki/db/id` from browser
code — it re-exports Drizzle; the browser imports the declaration from the
`model/ids.ts` file instead.

`storyId.create()` returns an ID or `IdGenerationFailure`; check direct calls
before using their value. Generated primary and required columns bridge failures
with `orThrow` at Drizzle's scalar default callback. A raw insert rejects with
`UnexpectedFailure` and writes no row. Owned transactions roll back and return the
original declared ID failure; `TRANSACTION_FAILURES` and `transactionErrorMap`
include `ID_GENERATION_FAILURES`. Supplying an explicit ID skips its default.
`createId` and `createPrefixedId` return the same canonical generation failures. They share the secure generator;
no producer falls back to `Math.random`. Their stored format remains a 24-character
lowercase alphanumeric body starting with a letter, with the prefix concatenated
exactly as supplied. Legacy empty and punctuation prefixes remain accepted.
The generation algorithm changes from Cuid2 to the shared Web Crypto sampler.
See the [legacy ID upgrade guide](upgrades/legacy-id-failures.md).

### Temporal columns

`@arki/db/temporal` maps Postgres dates and timestamps to `@arki/date` values:

```ts
import { pgTable } from 'drizzle-orm/pg-core';

import { now } from '@arki/date/clock';
import { instant, plainDate } from '@arki/db/temporal';

export const bookings = pgTable('bookings', {
  day: plainDate('day').notNull(), // date ↔ PlainDate
  confirmedAt: instant('confirmed_at'), // timestamp with time zone ↔ Instant
  createdAt: instant('created_at', { withTimezone: false }) // an existing `timestamp` column, read as UTC
    .$defaultFn(() => now())
    .notNull(),
});
```

- The SQL types are exactly Drizzle's own, so switching an existing `timestamp(name)` column to `instant(name, { withTimezone: false })` changes the TypeScript type and nothing in the database. Diff `drizzle-kit export` before and after to confirm.
- Both columns ask Drizzle for Postgres text on every driver (node-postgres, postgres.js, PGlite, Bun SQL), so one strict parser reads them all. BC dates round-trip: the codec converts Temporal's signed ISO year (`-000043-03-15`, where 1 BC is year 0) to Postgres' `0044-03-15 BC` and back. `infinity` and malformed text never become a wrong date: Drizzle's `fromDriver` cannot return a failure, so the codec throws an `UnexpectedFailure` whose `failure` is `StoredValueUnreadable` (`db.stored_value_unreadable`), never a raw `RangeError`. The SQLite `instant` does the same for `NaN` or out-of-range milliseconds.
- Every session this package opens runs in UTC (node-postgres pools, Bun SQL, PGlite), so a `now()` default on an `instant(name, { withTimezone: false })` column reads back as the current moment whatever the server's `TimeZone` or the process `TZ`. For a PGlite you open yourself, call `pinSessionToUtc(pglite)` from `@arki/db/runtime-local`.
- There is no zoned column: Postgres stores no zone. Store the zone in a `text` column and read with `zoned(instant, zone)`.
- Tables owned by an auth library (Better Auth) keep `Date` columns: the library writes and reads them itself.
