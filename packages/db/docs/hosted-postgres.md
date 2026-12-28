# Hosted Postgres

Connect to Neon, Supabase, PlanetScale Postgres, CockroachDB or your own PgBouncer.


Neon, Supabase, PlanetScale Postgres and CockroachDB connect with the default `pg` driver. Queries work through a connection pooler. Session features do not: behind a pooler in transaction mode, `LISTEN` hears nothing and a session lock is held by whoever gets the connection next. So the `db()` plugin publishes a second, small pool, `sessionPool`, on the direct URL.

| Host                                    | `DB_URL`                  | `DB_DIRECT_URL`                                | `LISTEN`                | Notes                                                                                                                                                                                                                |
| --------------------------------------- | ------------------------- | ---------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plain Postgres                          | the server                | not needed                                     | yes                     | `sessionPool` reuses `DB_URL`.                                                                                                                                                                                       |
| Neon                                    | the `-pooler` URL         | the direct URL                                 | through `DB_DIRECT_URL` | Detected: without `DB_DIRECT_URL`, `sessionPool.connect()` refuses.                                                                                                                                                  |
| Supabase                                | the pooler on port `6543` | the direct connection, or the pooler on `5432` | through `DB_DIRECT_URL` | Port `6543` is detected. Port `5432` (session mode) counts as direct.                                                                                                                                                |
| PlanetScale Postgres                    | the PgBouncer URL         | the direct URL                                 | through `DB_DIRECT_URL` | Not detected: set `DB_DIRECT_URL` yourself.                                                                                                                                                                          |
| Self-hosted PgBouncer, transaction mode | the PgBouncer URL         | the server                                     | through `DB_DIRECT_URL` | Not detected: set `DB_DIRECT_URL` yourself.                                                                                                                                                                          |
| CockroachDB                             | the cluster               | not needed                                     | **no**                  | `LISTEN` fails with SQLSTATE `42601`, so listeners and lock wake-ups must poll. Retries on `40001` work. Plain `INT` is 64-bit and node-postgres returns it as a string: use `integer` (`int4`) for numbers you add. |

CockroachDB is checked by `ARKI_DB_CRDB=1 bun run test -- src/cockroach.crdb.test.ts` (it needs Docker).

Wire `sessionPool` into whatever holds a session:

```ts skip="wiring inside a Dot app; @arki/journal and @arki/lock are not dependencies of this package"
import { listenOnPool } from '@arki/db/pg';

// A journal worker hears the wake channel through the direct connection.
journal.worker(services.db, { listen: listenOnPool(services.sessionPool, journal.wakeChannel) });

// A lock lease wakes waiters on release.
pgLease(services.db, { ttl, listen: () => services.sessionPool.connect() });
```

Run migrations against `DB_DIRECT_URL` too. Neon requires it, and a migration that takes a lock needs the session to last.

Without Dot, `resolveDirectUrl({ url, directUrl })` from `@arki/db/pg` returns the URL to give your own listen pool, or a `db.session_needs_direct_url` failure when `url` is a known pooler.
