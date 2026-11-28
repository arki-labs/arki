/** The Bun SQL driver entry, used through the `bun` export condition. */
import type { AnyRelations } from 'drizzle-orm';
import type { BunSQLDatabase } from 'drizzle-orm/bun-sql/postgres';
import type { DrizzlePgConfig } from 'drizzle-orm/pg-core/utils';
import { SQL } from 'bun';
import { drizzle } from 'drizzle-orm/bun-sql/postgres';

import { debugInit } from './debug.js';
import { env } from './env.js';
import { UTC_STARTUP_PARAMETERS } from './session-time-zone.js';

/**
 * Initialize database with Bun's native SQL driver.
 * @param connectionString - PostgreSQL connection string.
 * @param config - Drizzle pg configuration.
 */
export const initDb = <TRelations extends AnyRelations>(
  connectionString: string,
  config: Omit<DrizzlePgConfig<TRelations>, 'relations'> & { relations: TRelations },
): BunSQLDatabase<TRelations> => {
  debugInit.debug('[bun] Initializing database with connection string (logger: {logger})', { logger: !!config.logger });

  // Every connection opens in UTC, so `now()` defaults agree with `instant` columns.
  const client = new SQL(connectionString, { connection: UTC_STARTUP_PARAMETERS });

  const db = drizzle<TRelations>({ ...config, client });

  debugInit.debug('[bun] Database initialized successfully with Bun SQL driver');

  return db;
};

/**
 * Create a database connection using environment configuration with Bun SQL.
 * @param config - Drizzle pg configuration.
 * @throws The `@arki/env` validation error naming `DB_URL` when it is missing or not a URL.
 */
export function createDb<TRelations extends AnyRelations>(
  config: Omit<DrizzlePgConfig<TRelations>, 'relations'> & { relations: TRelations },
): BunSQLDatabase<TRelations> {
  debugInit.debug('[bun] Creating database from environment configuration');

  // `env.DB_URL` is validated (a URL) on first read, so a missing one throws the env validation error naming `DB_URL`.
  const connectionUrl = env.DB_URL;

  const db = initDb(connectionUrl, {
    ...config,
    logger: config.logger ?? (env.DB_LOGGING || env.NODE_ENV === 'development'),
  });

  debugInit.debug('[bun] Database created successfully');

  return db;
}

export { getDbConnectionOptions, getDbConnectionParams } from './connection-options.js';

export type { BunSQLDatabase } from 'drizzle-orm/bun-sql/postgres';
