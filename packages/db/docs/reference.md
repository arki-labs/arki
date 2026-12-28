# Reference

Environment variables, smaller exports and telemetry.

Contents:

- [Environment variables](#environment-variables)
- [Smaller exports](#smaller-exports)
- [Observability](#observability)

## Environment variables

| Variable                                   | Purpose                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `DB_URL`                                   | Primary Postgres connection URL.                                                                 |
| `DB_DIRECT_URL`                            | Direct URL for `sessionPool` when `DB_URL` is a pooler. See [Hosted Postgres](hosted-postgres.md). |
| `PGHOST`, `PGPORT`, `PGUSER`, …            | Individual params when `DB_URL` is not used.                                                     |
| `DB_POOL_MIN`, `DB_POOL_MAX`               | Connection pool sizing (default `2` / `20`).                                                     |
| `DB_POOL_IDLE_TIMEOUT`                     | Idle pool timeout in ms (default `30000`).                                                       |
| `DB_POOL_CONNECTION_TIMEOUT`               | Acquire timeout in ms (default `2000`).                                                          |
| `DB_LOGGING`                               | Enable Drizzle logger when truthy.                                                               |
| `DB_STATEMENT_TIMEOUT`, `DB_QUERY_TIMEOUT` | Per-statement / per-query timeouts in ms.                                                        |

## Smaller exports

These are less common. Each has one job.

- `createColumnKit` builds the shared column helpers for one dialect. `pgColumns` and `sqliteColumns` use it.
- `replayColumn` replays a column spec on a dialect's column builder.
- `IndexSpec` is what `c.index(name)` returns. `IndexExtra` is the built index. `.where()` makes it partial.
- `createSchemaFactory` and `createUpdateSchema` come from Drizzle. They turn a table into a Zod schema, next to `createSelectSchema` and `createInsertSchema`.
- `instantToDriver` and `instantFromDriver` convert an `Instant` to and from the text a Postgres timestamp column uses.
- `plainDateToDriver` and `plainDateFromDriver` do the same for a `PlainDate` and a Postgres `date` column.
- `parseTransactionSettings` checks `{ isolation, retries }`. A bad value throws `ARKI_DB_TX_E002`. Nothing is clamped.
- `DB_TRANSACTION_ERROR_CODES` lists the `ARKI_DB_TX_E###` codes that `runTransaction` and `transactionalProcedure` can throw.
- `noEffectsInTransaction` is the ESLint rule behind `db/no-effects-in-transaction`. It flags a call inside transactional code that a rollback cannot undo.
- `SessionNeedsDirectUrl` is the failure you get when a session feature (`LISTEN`, session locks) gets a pooled URL and no direct one. Set `DB_DIRECT_URL`.
- `isLocalLibsqlUrl` tells you if a libSQL URL names a file or memory database in this process, not a server.
- `unrefTimer` lets the process exit while a background timer waits.

## Observability

Spans (OpenTelemetry API only, tracer `@arki/db`; nothing is exported until the app configures an SDK):

| Span | When | Attributes |
| --- | --- | --- |
| `db.transaction` | each `runTransaction(...)`, all retries included; `transactionalProcedure` runs one per request | `failure.code` on a rolled-back outcome |
| `db.transaction.once` | each single-attempt transaction: the Dot `transactions()` handle, a journal command | `failure.code` on failure |
| `db.unit_of_work` | each `createUnitOfWork(...)` call | `failure.code` on failure |
| `db.listen.start` | each `listenOnPool(...)` subscription start | `failure.code` on failure |
| `db.migrations.read`, `db.migrations.pending`, `db.migrations.apply` | `readMigrations`, `pendingMigrations`, `migrateDb` | `failure.code` on failure |
| `db.local.init`, `db.local.acquire`, `db.local.close` | `initDbRuntimeLocal`: open, owner lock, close | `failure.code` on failure |

Only a fault (status 500 or higher) or a throw (`failure.unexpected_defect`) sets error status. Spans start under the active context: in a Dot app, a transaction a usecase opens nests under the `feature.<feature>.<usecase>` span. No span carries SQL, parameters, rows or connection strings.

Metrics: `db.operations` (counter; `operation`, `failure.code`), `db.operation.duration` (histogram, seconds; same dimensions).

`@arki/log` retry events record attempt, SQLSTATE and delay; the shared boundary records rollback and classified attempt outcomes under `arki:db:outcome`.

Not instrumented: queries — the driver's instrumentation (`pg`, PGlite, libSQL) spans them, so `@arki/db` adds no duplicate query spans. Schema composition and keyset helpers are pure computation.
