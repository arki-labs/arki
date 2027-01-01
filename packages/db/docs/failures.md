# Failures and error codes

What `@arki/db` returns, what it throws, and what to do about each.

Contents:

- [How transactions fail](#how-transactions-fail)
- [Returned failures](#returned-failures)
- [Thrown errors](#thrown-errors)
- [Upgrade notes](#upgrade-notes)

## How transactions fail


`runTransaction` returns the exact callback result union plus `TransactionFailure`,
which is inferred from `TRANSACTION_FAILURES`. Ordinary values commit unchanged;
a returned Failure rolls back and preserves identity. Driver errors and callback
defects become typed outcomes. Static misuse still throws `DbTransactionError`.

```ts
import { runTransaction } from '@arki/db/transaction';
import { isFailure } from '@arki/failure';

async function transfer(db: Parameters<typeof runTransaction>[0]) {
  const result = await runTransaction(db, async () => 'done' as const, { retries: 3 });
  if (isFailure(result)) return result;
  return result;
}
```

Use `runTransactionOnce(db, callback)` to preserve the driver's isolation/savepoint
policy and execute once. `createUnitOfWork` and Dot's `transactions()` share this
single-attempt boundary; they do not introduce retries or change isolation.

Native oRPC keeps its framework exception protocol. Declare
`oc.errors(transactionErrorMap)` from `@arki/db/orpc`; the map retains each original
failure definition for client revival. The middleware classifies `next().output`,
rolls back returned failures and restores the complete result wrapper with its
context. Native oRPC errors and output-validation errors retain their identity.

Browser-shared contracts use `errorMap(...TRANSACTION_FAILURES)` from
`@arki/failure/orpc` and `@arki/db/contract`. Keep the native middleware import at
the adapter boundary.

For uncertain commits, reconcile using an idempotency key or durable receipt.
See [Ambiguous commits and receipts](transactions.md#ambiguous-commits-and-receipts).


## Returned failures

Expected problems come back as failure values. Check them with `isFailure` from `@arki/failure`.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `TransactionConflict` | `db.transaction_conflict` | Postgres aborted every allowed attempt with a serialization conflict or deadlock. | Shorten the transaction, or try again later. Read `attempts` and the SQLSTATE from `result.data`. |
| `TransactionUnavailable` | `db.transaction_unavailable` | The connection failed. | Restore the connection. The private cause has the detail. |
| `TransactionRejected` | `db.transaction_rejected` | Postgres rejected a statement or `COMMIT`, for example a constraint violation. | Fix the write using the SQLSTATE. It is not a transient outage. |
| `TransactionCommitUncertain` | `db.transaction_commit_uncertain` | The work finished but the driver did not confirm `COMMIT`. The writes may be saved. | Check with an idempotency key or a receipt. Do not repeat the write blindly. |
| `TransactionCancelled` | `db.transaction_cancelled` | The abort signal stopped work before `COMMIT` or while waiting for the next attempt. | Respect the cancel. |
| `TransactionDefect` | `db.transaction_defect` | The callback or driver threw an error nobody expected. | Fix the failing code. The private cause has the detail. |
| `IdGenerationFailure` family | see `ID_GENERATION_FAILURES` | Web Crypto was not available to make an id. | Run on a runtime with Web Crypto. |
| `SessionNeedsDirectUrl` | `db.session_needs_direct_url` | A session feature (`LISTEN`, a session lock) got a pooled URL and no direct one. | Set `DB_DIRECT_URL`. |
| `DataDirInUse` | `db.local_data_dir_in_use` | Another live process owns this PGlite data directory. | Close its handle, or pick another directory. |
| `InvalidCursor`, `InvalidCursorValue` | from `@arki/contracts` | A page cursor is malformed, or a row key cannot be turned into a cursor. | Reject the cursor. Start again from the first page. |
| `StoredValueUnreadable` | `db.stored_value_unreadable` | A stored value cannot be read as its column type (Postgres `infinity`, a BC date). Thrown inside an `UnexpectedFailure`. | Repair the stored value, or read the column as text. |

## Thrown errors

A thrown error means your setup is wrong. `DbTransactionError` and the plugin errors carry the code below.

| Code | When | What you do |
| --- | --- | --- |
| `ARKI_DB_TX_E001` | Every attempt failed with `40001` or `40P01`. | Shorten the transaction, touch rows in a fixed order, or raise `retries` (at most 10). |
| `ARKI_DB_TX_E002` | `isolation` is not `serializable`, `retries` is not a whole number from 0 to 10, or an option key is unknown. | Fix the options. Nothing is clamped. |
| `ARKI_DB_TX_E003` | A transactional procedure ran inside a context that is already in a transaction. | Open one transaction per call. Call the usecase directly. |
| `ARKI_DB_TX_E004` | `transact` is not the last `.use()`, or `implement` did not get `transactionalProcedureConfig`. | Put `.use(transact)` last and pass the config. |
| `ARKI_DB_TX_E005` | The transactional handler returned a stream. | Return plain data. Stream from another procedure. |
| `ARKI_DB_TX_E006` | The database you passed is already a transaction. | Pass the root database. |
| `ARKI_DB_TX_E007` | SQLite on a driver other than libSQL (bun:sqlite, node:sqlite, better-sqlite3). | Open the database with `createLibsqlDb` or `db()` from `@arki/db/libsql/dot`. |
| `ARKI_DB_PLUGIN_E001` | The Dot `db` plugin ran with no URL: no `url` thunk and no `DB_URL`. | Set `DB_URL`, or pass `url` to `db()`. |
| `ARKI_DB_PLUGIN_E002` | `repos({ withTx })` used `withTx` as a repository name. | Rename the repository. |
| `ARKI_DB_PLUGIN_E003` | `reader(repo, [name])` named something that is not a method of the repository. | List only method names of the repository. |
| `ARKI_DB_PLUGIN_E004` | `sessionPool.connect()` ran on a known transaction pooler with no direct URL. | Set `DB_DIRECT_URL`, or pass `directUrl` to `db()`. |
| `ARKI_DB_PLUGIN_E005` | A `postgres:` URL went to the libSQL plugin, or a SQLite URL to the pg plugin. | Use the plugin that matches the URL. |
| `ARKI_DB_LISTEN_E001` | `listenOnPool` got a `retryMs` or `healthMs` that is not a positive, finite number. It is a `DbListenError`, a `RangeError`. | Pass a number above 0, or leave the option out. |

## Upgrade notes

Replace a transaction `try/catch` that handled exhausted retries with `TransactionConflict.is(result)`. Read the attempts and the SQLSTATE from `result.data`. RPC clients now handle `db.transaction_conflict` rather than the generic `CONFLICT` code. Register `transactionErrorMap` before you attach the middleware.

If you call another library that throws its own exceptions, turn them into failure values before the transaction sees them. Any other thrown error stays a defect (`TransactionDefect`).

`src/migrate.ts` still checks migration rows with Zod `.parse()`. Migration reading, query failures, start-up and pool shutdown still throw plain errors. Upgrade guides are in [`upgrades/`](upgrades/migration-outcomes.md).
