/**
 * `closeDb` ends the pool behind a database `@arki/db` built, once.
 *
 * Why: a test or script that stops its Postgres while the pool is still open gets an unhandled
 * `57P01` (terminating connection). Before `closeDb`, the builder's Drizzle type hid `$client`, so
 * apps read it with `Reflect.get`. A second close must be safe: `pg.Pool` rejects a second `end()`,
 * and shutdown code often closes on more than one path.
 */
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { defineRelations, sql } from 'drizzle-orm';
import { integer, pgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { initDb as buildDb } from './builder.js';
import { closeDb } from './close.js';
import { createDb } from './factory.js';
import { initDb } from './init.js';

const counters = pgTable('counters', { id: integer('id').primaryKey() });
const relations = defineRelations({ counters });

/** Drizzle wraps the driver error; `pg` names the cause: the pool was ended. */
const endedPool = { cause: expect.objectContaining({ message: expect.stringMatching(/after calling end on the pool/) }) };

let container: StartedPostgreSqlContainer;
let url: string;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  url = container.getConnectionUri();
}, 120_000);

afterAll(async () => {
  await container.stop();
});

describe('closeDb', () => {
  it('ends the pool: no open clients remain and a later query fails', async () => {
    const db = initDb(url, { relations });
    await db.execute(sql`select 1`);
    expect(db.$client.totalCount).toBe(1);

    await closeDb(db);

    expect(db.$client.ended).toBe(true);
    expect(db.$client.totalCount).toBe(0);
    await expect(db.execute(sql`select 1`)).rejects.toMatchObject(endedPool);
  });

  it('closes the pool behind the builder and createDb, the shapes apps build', async () => {
    const built = buildDb.relations(relations).create({ connectionString: url }).db;
    const fromEnv = createDb({ relations, url });
    await built.execute(sql`select 1`);
    await fromEnv.execute(sql`select 1`);

    await closeDb(built);
    await closeDb(fromEnv);

    expect(built.$client.totalCount).toBe(0);
    expect(fromEnv.$client.totalCount).toBe(0);
    await expect(built.execute(sql`select 1`)).rejects.toMatchObject(endedPool);
  });

  it('a second call, after or during the first, resolves without ending the pool again', async () => {
    const db = initDb(url, { relations });
    await db.execute(sql`select 1`);

    const first = closeDb(db);
    const during = closeDb(db);
    await first;
    await expect(during).resolves.toBeUndefined();
    await expect(closeDb(db)).resolves.toBeUndefined();
    expect(db.$client.totalCount).toBe(0);
  });

  it('a closed pool stays quiet when its server stops', async () => {
    const own = await new PostgreSqlContainer('postgres:17-alpine').start();
    const db = initDb(own.getConnectionUri(), { relations });
    await db.execute(sql`select 1`);
    const poolErrors: Error[] = [];
    db.$client.on('error', (error) => poolErrors.push(error));

    await closeDb(db);
    await own.stop();

    expect(poolErrors).toEqual([]);
  });
});
