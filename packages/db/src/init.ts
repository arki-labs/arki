/** Open a node-postgres pool and wrap it in Drizzle: `initDb`. */
import type { AnyRelations } from 'drizzle-orm';
import type { DrizzlePgConfig } from 'drizzle-orm/pg-core/utils';
import type { PoolConfig } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import { debugInit } from './debug.js';
import { withUtcSessions } from './session-time-zone.js';

const Pool = pg.Pool;
debugInit.debug('[init] Using pg (pure JS) for database connections');

export const initDb = <TRelations extends AnyRelations>(
  connectionString: string,
  config: Omit<DrizzlePgConfig<TRelations>, 'relations'> & { relations: TRelations },
) => {
  debugInit.debug('[init] Initializing database with connection string (logger: {logger})', {
    logger: !!config.logger,
  });

  // Every connection runs in UTC, so `now()` defaults agree with `instant` columns.
  const client = new Pool(withUtcSessions({ connectionString }));

  const db = drizzle<TRelations>({ ...config, client });
  debugInit.debug('[init] Database initialized successfully (sessions pinned to UTC)');

  return db;
};

export const initDbWithOptions = <TRelations extends AnyRelations>(
  poolConfig: PoolConfig,
  config: Omit<DrizzlePgConfig<TRelations>, 'relations'> & { relations: TRelations },
) => {
  debugInit.debug('[init] Initializing database with pool config (min: {min}, max: {max}, logger: {logger})', {
    min: poolConfig.min ?? 0,
    max: poolConfig.max ?? 10,
    logger: !!config.logger,
  });

  // Every connection runs in UTC; a caller's own `verify` still runs after the pin.
  const client = new Pool(withUtcSessions(poolConfig));

  const db = drizzle<TRelations>({ ...config, client });
  debugInit.debug('[init] Database initialized with custom pool configuration (sessions pinned to UTC)');

  return db;
};

export { closeDb } from './close.js';
export { createDb } from './factory.js';
export { getDbConnectionOptions, getDbConnectionParams } from './connection-options.js';
export { DB_COMPOSITION_ERROR_CODES, DbCompositionError, composeSchema, createUnitOfWork } from './composition.js';
/** Stable codes of a mistake in the options of `listenOnPool`, and the `RangeError` that carries them. */
export { DB_LISTEN_ERROR_CODES, DbListenError } from './listen-errors.js';
/** The code of a `DbListenError`. */
export type { DbListenErrorCode } from './listen-errors.js';
export type { ComposedSchema, TransactionalDb, UnitOfWork, UnitOfWorkScopes } from './composition.js';
