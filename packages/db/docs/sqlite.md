# SQLite (libSQL)

Use SQLite through libSQL, and write tables once for both databases.

Contents:

  - [Tables a package ships: the column kit](#tables-a-package-ships-the-column-kit)


An app can keep its own tables in SQLite: a local file, `:memory:`, or a Turso / libSQL server. Install the optional peer `@libsql/client`, then use the libSQL plugin from its own entry:

```ts skip="needs @libsql/client and a Dot app; see src/libsql/dot.test.ts"
import { db } from '@arki/db/libsql/dot';

export const database = db({ relations, url: () => env.DB_URL }); // DB_URL=file:./data/app.db
```

`@arki/db/libsql/dot` is a separate entry, so `@arki/db/dot` never loads `@libsql/client`: a Postgres app builds without it. Pass `authToken: () => env.DB_AUTH_TOKEN` for a Turso server. `dbMigrations()` still comes from `@arki/db/dot`.

Without Dot, `createLibsqlDb({ url, relations })` from `@arki/db/libsql` returns `{ db, close }`. Tables come from `@arki/db/sqlite`, which re-exports `drizzle-orm/sqlite-core` and adds `idColumns`. Then `runTransaction`, `createUnitOfWork`, `isUniqueViolation`, `migrateDb` and `dbMigrations()` work as they do on Postgres.

What is different:

- **One write transaction at a time per process.** SQLite has one writer. `@libsql/client` runs every connection on the one JavaScript thread, so a second writer cannot wait inside SQLite. Instead `@arki/db` queues local calls: a transaction keeps its turn until it commits or rolls back, and other calls wait for it. Keep transactions short. Inside a transaction, query through `tx`: a query on the root `db` waits for the transaction to end, so it never returns.
- **Several processes on one file work, with retries.** Another process's lock reaches you as `SQLITE_BUSY`, which `runTransaction` retries like a Postgres `40001`.
- **Errors read as SQLSTATE.** A duplicate key is `23505`, a broken foreign key `23503`, a missing value `23502`, a failed check `23514`. `findDatabaseError(error)` from `@arki/db/errors` returns `{ sqlState, constraint }` on either dialect. SQLite names columns, not constraints, so `isUniqueViolation(error, 'some_constraint')` is always false there.
- **No isolation levels.** SQLite is serializable already. Transactions start with `BEGIN IMMEDIATE`.
- **No schemas.** `migrationsSchema` does not apply; the bookkeeping table sits in the main database.
- **Only libSQL.** bun:sqlite, node:sqlite and better-sqlite3 commit when an async callback returns, so a throw after an `await` keeps its writes. `runTransaction` refuses them with `ARKI_DB_TX_E007`.
- **Packages on SQLite:** `@arki/auth` (`./sqlite`, without the workspace scoping helpers), `@arki/fs` (`./sqlite`), `@arki/offline` and `@arki/ai` (`./drizzle/sqlite`) ship their tables through the column kit below. `@arki/lock` (`./sqlite`, `sqliteLease`), `@arki/schedule` on it, and `@arki/pubsub` (`./sqlite`) run there too. **Still Postgres-only:** `@arki/payments`, `@arki/mail`, `@arki/journal` and `@arki/live`.

### Tables a package ships: the column kit

A package that ships tables writes each one once, against a `ColumnKit`. The app passes the kit for its database, and gets that database's real Drizzle table:

```ts skip="illustrates a package's table factory"
import type { ColumnKit, Dialect } from '@arki/db/columns';
import { pgColumns, pgSchema } from '@arki/db/pg';
import { sqliteColumns } from '@arki/db/sqlite';

export function noteTables<D extends Dialect>(c: ColumnKit<D>) {
  const notes = c.table(
    'notes',
    {
      id: c.id(noteId).primaryColumn(),
      title: c.varchar('title', { length: 200 }).notNull(),
      settings: c.json('settings', settingsSchema),
      createdAt: c.timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [c.index('notes_created').on(t.createdAt, c.desc(t.id))],
  );
  return { notes };
}

const onPostgres = noteTables(pgColumns(pgSchema('notes'))); // tables in the `notes` schema
const onSqlite = noteTables(sqliteColumns({ prefix: 'notes_' })); // SQLite has no schemas: a name prefix
```

- **Same types as hand-written tables.** `noteTables(pgColumns())` has exactly the type `pgTable('notes', { … })` would have, and the SQLite tables exactly the type of `sqliteTable`. Rows, inserts, `$type<…>()` and drizzle-kit work unchanged. On Postgres, drizzle-kit cannot tell a kit table from the hand-written one, so moving a package's tables to the kit needs no migration.
- **Columns:** `text` (with `enum`), `varchar`, `char`, `integer`, `bigint` (a JS `number`), `serial` (an auto-incrementing primary key: `bigserial` on Postgres, `autoincrement` on SQLite), `boolean`, `json` (typed by `$type` or checked by a Zod schema, as `jsonColumn` does), `timestamp` (`Date`), `instant` (`Temporal.Instant`), and `id(declaration)` for ids declared with `defineId`. Modifiers mirror Drizzle's: `notNull`, `primaryKey`, `default`, `defaultNow`, `$defaultFn`, `$onUpdateFn`, `$type`, `unique`, `references`. Extras: `index`, `uniqueIndex` (with `.where()` for a partial index), `unique`, `check`, `desc`.
- **On SQLite:** `jsonb` becomes JSON `text`, timestamps become integer milliseconds, and `varchar(n)` / `char(n)` become `text` plus a `CHECK` on `length()`, so the Postgres limit still holds. Index names take the prefix, because SQLite index names are global to the database.
- **Queries stay per dialect.** Drizzle's Postgres and SQLite query builders are different classes, so one query body cannot take either database. A package keeps one query file per dialect, each fully typed, and runs one behavior test suite against both.
