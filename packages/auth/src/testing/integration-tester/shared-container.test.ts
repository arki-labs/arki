/**
 * Runs on real Docker. A Vitest run shares one Postgres container (`setupGlobalTestContainers`); each
 * test file's tester must get its own migrated database in it, and hand that database's address to
 * the context, so an app the test starts reads the same tables the tester migrated.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AnyRelations } from 'drizzle-orm';
import type { NodePgDatabase, NodePgTransaction } from 'drizzle-orm/node-postgres';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { orThrow } from '@arki/failure';
import { initDb } from '@arki/db/builder';
import { POSTGRES_URL_ENV_KEY, startPostgresContainer } from '@arki/testing/containers';

import { createUserId } from '../../ids.js';

import type { TestUser } from './types';
import { initTester } from './tester-builder';

const widgets = pgTable('widgets', { id: serial('id').primaryKey(), name: text('name').notNull() });
const schema = { widgets };

type Handle = NodePgDatabase<AnyRelations> | NodePgTransaction<AnyRelations>;
type Context = { db: Handle; connectionString: string };
type Caller = { addWidget(name: string): Promise<void> };

const user: TestUser = { id: orThrow(createUserId()), email: 'test@example.com', name: 'Test' };

function createTester() {
  return initTester
    .context<Context>()
    .caller<Caller>()
    .create({
      schema,
      migrationsFolder: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__/migrations'),
      createDatabase: connectionString => initDb.schema(schema).create({ connectionString, isDev: true }).db,
      createRepositories: () => ({}),
      createContext: ({ db, connectionString }) => ({ db, connectionString }),
      createCaller: ({ context }) => ({
        async addWidget(name) {
          await context.db.insert(widgets).values({ name });
        },
      }),
      defaultUsers: { user, moderator: user, admin: user },
    })
    .tester.create();
}

describe('the shared Postgres container', { timeout: 240_000 }, () => {
  let container: StartedPostgreSqlContainer;
  const first = createTester();
  const second = createTester();

  beforeAll(async () => {
    container = await startPostgresContainer();
    process.env[POSTGRES_URL_ENV_KEY] = container.getConnectionUri();
    await first.setup();
    await second.setup();
  });

  afterAll(async () => {
    await Promise.allSettled([first.teardown(), second.teardown()]);
    delete process.env[POSTGRES_URL_ENV_KEY];
    await container.stop();
  });

  it('gives each test file its own database, so one file never sees another file’s rows', async () => {
    await first.asUser().caller.addWidget('first file');

    expect(await second.db.select().from(widgets)).toEqual([]);
    expect(first.context.connectionString).not.toBe(second.context.connectionString);
  });

  it('hands the context the migrated database, not the container’s empty default one', async () => {
    const shared = new URL(container.getConnectionUri());
    const own = new URL(first.context.connectionString);
    expect(own.host).toBe(shared.host);
    expect(own.pathname).not.toBe(shared.pathname);

    const appDatabase = initDb.schema(schema).create({ connectionString: first.context.connectionString, isDev: true }).db;
    try {
      const rows = await appDatabase.select({ name: widgets.name }).from(widgets);
      expect(rows.map(row => row.name)).toEqual(['first file']);
    } finally {
      await appDatabase.$client.end();
    }
  });
});
