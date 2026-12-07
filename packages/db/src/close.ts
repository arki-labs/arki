/** Close the connection pool behind a database `@arki/db` built: `closeDb`. */
import { debugInit } from './debug.js';

/**
 * A database whose driver pool ends with `end()`. Drizzle puts the pool on `$client`.
 * This fits what `initDb`, `initDbWithOptions`, `createDb` and the `initDb` builder's `.db` return,
 * on node-postgres (`pg.Pool`) and on Bun SQL (`@arki/db/bun`, the `bun` condition of `./init`). PGlite has no `end()`: close it with the `close`
 * that `initDbRuntimeLocal` returns.
 */
type PooledDb = { readonly $client: { end(): Promise<void> } };

/**
 * One close per pool. A later call gets the first call's promise, so the pool is never ended twice
 * (`pg.Pool` rejects a second `end()`). Weak keys let a closed pool be garbage collected.
 */
const closing = new WeakMap<object, Promise<void>>();

/**
 * Close the connection pool behind a database built by `@arki/db`: wait for in-flight queries,
 * then close every connection. Afterwards each query on `db` fails.
 *
 * Call it once at shutdown (a test's `afterAll`, a script's last line), before the Postgres server
 * stops. A pool still open when the server stops reports `57P01` (terminating connection) as an
 * unhandled error. A Dot app closes its own pool on dispose; do not call this on a Dot `db` service.
 *
 * A second call is a no-op: it returns the first call's promise, so code that closes on several
 * shutdown paths is safe. Closing has no expected failure; a driver error rejects the promise.
 *
 * @example
 * ```ts
 * import { closeDb, initDb } from '@arki/db';
 *
 * const db = initDb(process.env.DB_URL ?? '', { relations: {} });
 * await closeDb(db);
 * ```
 */
export function closeDb(db: PooledDb): Promise<void> {
  const pool = db.$client;
  const pending = closing.get(pool);
  if (pending !== undefined) {
    debugInit.debug('[close] Pool already closed or closing; returning the first close');
    return pending;
  }
  debugInit.debug('[close] Closing the database pool');
  const closed = pool.end();
  closing.set(pool, closed);
  return closed;
}
