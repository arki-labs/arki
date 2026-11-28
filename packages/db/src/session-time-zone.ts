/**
 * Every database session this package opens runs in UTC.
 *
 * `instant(name, { withTimezone: false })` reads a stored wall clock as UTC, and
 * Postgres fills `now()` (and casts `timestamptz` to `timestamp`) in the session's
 * zone. A UTC session makes the two agree whatever the server's `TimeZone` or the
 * process's `TZ` (PGlite starts in the process zone).
 *
 * node-postgres takes a `SET` when a connection opens rather than a startup
 * `options=-c TimeZone=UTC`, because PgBouncer-style poolers reject that startup
 * option but track and replay a `SET TIME ZONE`. Bun SQL sends `TimeZone` as a
 * plain startup parameter, which poolers track too.
 */
import type { PGlite } from '@electric-sql/pglite';
import type { PoolConfig } from 'pg';

/** The statement that pins a session to UTC. */
const UTC_SESSION_SQL = "SET TIME ZONE 'UTC'";

/** The startup parameters that open a Bun SQL session in UTC. */
export const UTC_STARTUP_PARAMETERS = { TimeZone: 'UTC' };

/**
 * `poolConfig` with every new connection set to UTC before the pool hands it out.
 * The pin rides on pg-pool's `verify` hook, which runs once per new connection and
 * fails that checkout (and drops the connection) when the `SET` fails. A caller's
 * own `verify` runs after the pin, so it keeps working and may still choose another zone.
 */
export function withUtcSessions(poolConfig: PoolConfig): PoolConfig {
  const callerVerify = poolConfig.verify;
  return {
    ...poolConfig,
    verify: (client, done) => {
      client.query(UTC_SESSION_SQL).then(
        () => {
          if (callerVerify === undefined) done();
          else callerVerify(client, done);
        },
        (error: Error) => {
          done(error);
        },
      );
    },
  };
}

/**
 * Set a PGlite instance's one session to UTC. `initDbRuntimeLocal` and the Dot
 * `db({ driver: 'pglite' })` plugin already do this; call it for a PGlite you open yourself.
 *
 * @example
 * ```ts
 * import { PGlite } from '@electric-sql/pglite';
 * import { pinSessionToUtc } from '@arki/db/runtime-local';
 * const pglite = new PGlite('memory://');
 * await pinSessionToUtc(pglite);
 * ```
 */
export async function pinSessionToUtc(pglite: Pick<PGlite, 'exec'>): Promise<void> {
  await pglite.exec(UTC_SESSION_SQL);
}
