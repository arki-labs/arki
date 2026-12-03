/** Build a Drizzle database from the environment: `createDb` and the connection-option helpers. */
import type { AnyRelations, Logger } from 'drizzle-orm';

import { getPoolOptions } from './connection-options.js';
import { debugFactory } from './debug.js';
import { env } from './env.js';
import { initDbWithOptions } from './init.js';
import { poolEnv } from './pool-env.js';

/**
 * Create a database connection using environment configuration.
 * `url` overrides `DB_URL`; the pool settings come from the env, and `pool`
 * overrides any of them for this database only (a second pool that must stay
 * under a role's connection limit, say). With `url`, `DB_URL` is never read,
 * so it may be unset.
 *
 * `relations` is required (mark the field even when empty) so TypeScript can
 * infer the precise relations type for `db.query.*` autocomplete. Use
 * `defineRelations(schema, callback)` to build the value.
 *
 * @throws Error if neither `url` nor DB_URL is configured.
 */
export function createDb<TRelations extends AnyRelations>({
  url,
  pool,
  ...config
}: {
  relations: TRelations;
  logger?: boolean | Logger | undefined;
  url?: string | undefined;
  /** Pool settings that win over the `DB_POOL_*` / timeout env vars, for this database only. */
  pool?: Partial<ReturnType<typeof getPoolOptions>> | undefined;
}) {
  debugFactory.debug('[factory] Creating database from environment configuration');

  // `env.DB_URL` is validated (a URL) on first read, so a missing one throws the env validation error
  // naming `DB_URL` before this line returns. There is no separate "not configured" case.
  const connectionUrl = url ?? env.DB_URL;

  const connectionOptions = { ...getPoolOptions(), ...pool, connectionString: connectionUrl };

  debugFactory.debug(
    '[factory] Connection options (min: {min}, max: {max}, idleTimeout: {idleTimeoutMillis}ms, connTimeout: {connectionTimeoutMillis}ms)',
    {
      min: connectionOptions.min,
      max: connectionOptions.max,
      idleTimeoutMillis: connectionOptions.idleTimeoutMillis,
      connectionTimeoutMillis: connectionOptions.connectionTimeoutMillis,
    },
  );

  const db = initDbWithOptions<TRelations>(connectionOptions, {
    ...config,
    logger: config.logger ?? (poolEnv.DB_LOGGING || poolEnv.NODE_ENV === 'development'),
  });

  debugFactory.debug('[factory] Database created successfully');

  return db;
}

export { getDbConnectionOptions, getDbConnectionParams } from './connection-options.js';
