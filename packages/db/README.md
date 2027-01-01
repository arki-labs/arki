# @arki/db

> Open a Postgres or SQLite database with Drizzle, run safe transactions and make typed ids.

`@arki/db` sets up [Drizzle ORM](https://orm.drizzle.team) for you: a connection pool that reads its settings from environment variables, transactions that retry when Postgres reports a conflict, and branded id strings such as `usr_…`. It also runs a Postgres inside your process (PGlite) for tests and local work.

Use it when you already chose Drizzle and want the pool, the retries and the ids set up for you.

Contents: [Install](#install) · [Quick start](#quick-start) · [When not to use this](#when-not-to-use-this) · [Runtime support](#runtime-support) · [Common tasks](#common-tasks) · [Which one do I call?](#which-one-do-i-call) · [Failure behaviour](#failure-behaviour) · [Limits](#limits) · [Public imports](#public-imports) · [Documentation](#documentation) · [Support](#support)

## Install

```sh
npm install @arki/db drizzle-orm @arki/failure
# or
bun add @arki/db drizzle-orm @arki/failure
```

Also install the driver you use: `pg` for Postgres (the default), `@libsql/client` for SQLite, `@electric-sql/pglite` for the embedded database. The quick start below needs `@electric-sql/pglite`. Nothing else must be set up. A real Postgres needs one environment variable, `DB_URL`.

## Quick start

Open an in-memory PGlite database, run a SERIALIZABLE transaction, and read the row back.

```ts run expect
import { sql } from 'drizzle-orm';

import { initDbRuntimeLocal } from '@arki/db/runtime-local';
import { runTransaction } from '@arki/db/transaction';
import { orThrow } from '@arki/failure';

const { db, close } = orThrow(await initDbRuntimeLocal({ dataDir: 'memory://' }, { relations: {} }));

await db.execute(sql`create table note (id serial primary key, body text not null)`);
await runTransaction(db, async tx => {
  await tx.execute(sql`insert into note (body) values ('hello')`);
});

const result = await db.execute(sql`select body from note`);
console.log(result.rows[0]?.body);
orThrow(await close());
```

```text
hello
```

For a real Postgres, use `createDb` from `@arki/db/init`. It reads `DB_URL`. See [Connect to Postgres](#connect-to-postgres-from-the-environment) below.

## When not to use this

- You want a query builder or an ORM of your own. This package configures Drizzle. It does not hide it.
- You need a database other than Postgres or SQLite. Postgres runs on node-postgres, Bun SQL and PGlite; hosted Postgres works too (see [Hosted Postgres](docs/hosted-postgres.md)). SQLite runs on libSQL (see [SQLite (libSQL)](docs/sqlite.md)). MySQL is not supported.
- You want retries for any error. Only SQLSTATE `40001` (serialization failure) and `40P01` (deadlock) are retried. Everything else runs once.
- You need exactly-once effects inside a transaction. A `fetch` in a retried handler runs again. Move effects after the commit.
- You need a migration tool. `dbMigrations()` applies pending migrations at boot. Writing them is `drizzle-kit`.

## Runtime support

`@arki/db` runs on Node and Bun. Only the transaction helpers also run on Deno and in browsers. See [docs/runtimes.md](docs/runtimes.md) for the table and the test dates.

## Common tasks

### Connect to Postgres from the environment

`createDb` reads `DB_URL` and the pool settings (`DB_POOL_MAX` and others) from `process.env`. It throws when `DB_URL` is missing. Pass `url` to skip `DB_URL`, or `pool` to change the pool for one database.

```ts
import { createDb } from '@arki/db/init';
import { defineRelations } from '@arki/db/orm';
import { pgTable, text } from '@arki/db/pg';

const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
});

const db = createDb({ relations: defineRelations({ users }, () => ({})) });

const rows = await db.select().from(users);
console.log(rows.length); // 0 on a fresh database
```

Run it with `DB_URL=postgres://user:password@localhost:5432/app`. Close the pool with `closeDb(db)` at shutdown. More in [docs/usage.md](docs/usage.md).

### Make a typed id

`createPrefixedId('usr_')` returns a string typed as `usr_${string}`. `defineId` (from `@arki/contracts`) declares an id once, and `idColumns` turns it into table columns. See [docs/usage.md](docs/usage.md#ids-declared-once-idcolumnsdefineid).

```ts run
import { defineId } from '@arki/contracts';
import { createPrefixedId } from '@arki/db/id';
import { isFailure } from '@arki/failure';

const userId = createPrefixedId('usr_');
const postId = defineId('post_').create();

if (isFailure(userId) || isFailure(postId)) throw new Error('This example needs Web Crypto');
console.log(userId.startsWith('usr_'), postId.startsWith('post_')); // true true
```

### Run a transaction that retries

`runTransaction` runs your callback in a SERIALIZABLE transaction. When Postgres reports a conflict (`40001`) or a deadlock (`40P01`), it runs the whole callback again, up to `retries` extra times. It returns a failure value when it gives up. Effects such as `fetch` calls run again on each attempt: do them after the commit.

```ts run expect
import { sql } from 'drizzle-orm';

import { initDbRuntimeLocal } from '@arki/db/runtime-local';
import { runTransaction } from '@arki/db/transaction';
import { isFailure, orThrow } from '@arki/failure';

const { db, close } = orThrow(await initDbRuntimeLocal({ dataDir: 'memory://' }, { relations: {} }));
await db.execute(sql`create table account (id text primary key, cents integer not null)`);
await db.execute(sql`insert into account values ('ada', 1000)`);

const result = await runTransaction(
  db,
  async tx => {
    await tx.execute(sql`update account set cents = cents - 250 where id = 'ada'`);
    return 'moved' as const;
  },
  { retries: 3 },
);

console.log(isFailure(result) ? result.code : result);
orThrow(await close());
```

```text
moved
```

More: oRPC procedures, cross-feature transactions and the lint rule are in [docs/transactions.md](docs/transactions.md).

## Which one do I call?

| You have | Call | From |
| --- | --- | --- |
| Postgres, settings in environment variables | `createDb({ relations })` | `@arki/db/init` |
| A test or a local app with no server | `initDbRuntimeLocal({ dataDir }, { relations })` | `@arki/db/runtime-local` |
| SQLite (a file, memory, or a Turso server) | `createLibsqlDb({ url, relations })` | `@arki/db/libsql` |
| Neon, Supabase or another hosted Postgres | `createDb`, plus `DB_DIRECT_URL` | [docs/hosted-postgres.md](docs/hosted-postgres.md) |
| A Dot app (Dot is the arki app framework, `@arki/dot`) | `db()` | `@arki/db/dot` |

Under Bun, `@arki/db/init` uses Bun's built-in SQL driver by itself.

## Guides

- [Usage](docs/usage.md): connect, close, embedded database, ids, projections, temporal columns.
- [Transactions](docs/transactions.md): oRPC procedures, retries, guarantees, uncertain commits, lint rule.
- [Schema composition](docs/schema-composition.md): split tables and relations by feature.
- [Pagination](docs/pagination.md): keyset pages with a cursor.
- [Dot features](docs/dot.md): `repos()`, `transactions()`, `reader()`.
- [Hosted Postgres](docs/hosted-postgres.md) and [SQLite](docs/sqlite.md).
- [Failures and error codes](docs/failures.md), [reference](docs/reference.md) (environment variables, telemetry), [benchmarks](docs/benchmarks.md), [runtimes](docs/runtimes.md).
- [Backup and restore](docs/recipes/backup-restore.md) and the [upgrade guides](docs/upgrades/local-runtime.md).

## Failure behaviour

A thrown error means your setup is wrong (a bad option, a missing `DB_URL`). Expected problems come back as failure values: check them with `isFailure` from `@arki/failure`.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `TransactionConflict` | `db.transaction_conflict` | Every attempt hit a conflict or deadlock. | Shorten the transaction, or try again later. |
| `TransactionUnavailable` | `db.transaction_unavailable` | The connection failed. | Restore the connection. |
| `TransactionRejected` | `db.transaction_rejected` | Postgres rejected a statement or `COMMIT`. | Fix the write using the SQLSTATE. |
| `TransactionCommitUncertain` | `db.transaction_commit_uncertain` | `COMMIT` was not confirmed. The write may be saved. | Check with an idempotency key. Do not repeat blindly. |
| `TransactionCancelled` | `db.transaction_cancelled` | The abort signal stopped the work. | Respect the cancel. |
| `TransactionDefect` | `db.transaction_defect` | The callback threw an unexpected error. | Fix the callback. |
| `DataDirInUse` | `db.local_data_dir_in_use` | Another process owns this PGlite directory. | Close it, or use another directory. |
| `SessionNeedsDirectUrl` | `db.session_needs_direct_url` | A session feature got a pooled URL. | Set `DB_DIRECT_URL`. |

Thrown codes (`ARKI_DB_TX_E001` to `E007`, `ARKI_DB_PLUGIN_E001` to `E005`, `ARKI_DB_LISTEN_E001`) have one row each in [docs/failures.md](docs/failures.md), with the fix.

## Limits

- **Retries.** At most 10 extra attempts. The default is 3. `retries: 11` throws `ARKI_DB_TX_E002`. Nothing is clamped.
- **One data directory, one owner.** A second `initDbRuntimeLocal` on an open directory returns `DataDirInUse`.
- **PGlite has one connection.** It never produces `40001`. Prove retry behaviour on real PostgreSQL.
- **Keyset timestamps.** Declare them with `{ precision: 3 }` or `mode: 'string'`. A JS `Date` keeps milliseconds. Postgres keeps microseconds.
- **Effects.** A call inside transactional code runs once per attempt and is not rolled back.
- **The lint rule has blind spots.** Dynamic member names and SDK wrappers are not seen. See [the lint rule](docs/transactions.md#lint-dbno-effects-in-transaction).

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/db` | The same as `@arki/db/init`. |
| `@arki/db/init` | `createDb`, `initDb`, `initDbWithOptions` and `closeDb`. Under Bun it uses Bun SQL. |
| `@arki/db/factory` | `createDb` and the connection-option helpers. |
| `@arki/db/env` | The validated environment variables. |
| `@arki/db/builder` | The typed projection builder for event-sourced read models. |
| `@arki/db/client` | Type-only exports. Nothing here runs. Do not use it yet. |
| `@arki/db/runtime-local` | An embedded Postgres (PGlite) for tests and local work. |
| `@arki/db/id` | Prefixed ids and `idColumns`. |
| `@arki/db/id-factory` | The id factory behind `createPrefixedId`. |
| `@arki/db/orm` | Re-exports of `drizzle-orm`, its Zod helpers and `mergeRelations`. |
| `@arki/db/pg` | Re-export of `drizzle-orm/pg-core`, plus the Postgres column kit. |
| `@arki/db/libsql` | `createLibsqlDb`: SQLite through libSQL. Needs `@libsql/client`. |
| `@arki/db/libsql/dot` | The Dot plugin for libSQL. Needs `@libsql/client`. |
| `@arki/db/sqlite` | Re-export of `drizzle-orm/sqlite-core`, plus the SQLite column kit. |
| `@arki/db/columns` | Types for packages that write tables once for both databases. |
| `@arki/db/dialect` | `dialectOf(db)`: tells Postgres from SQLite. |
| `@arki/db/temporal` | Date columns that hold `@arki/date` values. |
| `@arki/db/bun` | The Bun SQL driver entry. |
| `@arki/db/dot` | `db()`, `dbMigrations()`, `repos()` and `reader()` for Dot apps. |
| `@arki/db/migrate` | Read, list and apply migrations. |
| `@arki/db/pagination` | `keysetQuery`: keyset pages with a cursor. |
| `@arki/db/transaction` | `runTransaction`: rollback and retry on `40001` and `40P01`. Runs anywhere. |
| `@arki/db/errors` | The failure definitions, `findDatabaseError` and `isUniqueViolation`. |
| `@arki/db/contract` | Browser-safe transaction failures for oRPC contracts. |
| `@arki/db/orpc` | `transactionalProcedure`: the oRPC middleware. Needs `@orpc/server`. |
| `@arki/db/eslint` | The `db/no-effects-in-transaction` lint rule. |

## Documentation

The guides are listed under [Guides](#guides). The Dot adapter is described in [docs/dot.md](docs/dot.md). For Dot itself, see [`@arki/dot`](https://www.npmjs.com/package/@arki/dot).

Benchmarks: [docs/benchmarks.md](docs/benchmarks.md).

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, your driver, and the error `code`.

## License

MIT — see [LICENSE](./LICENSE).
