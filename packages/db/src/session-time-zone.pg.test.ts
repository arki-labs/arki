/**
 * Every node-postgres session `@arki/db` opens runs in UTC, whatever the server's TimeZone.
 *
 * Why: `instant(name, { withTimezone: false })` reads a stored wall clock as UTC, but
 * Postgres fills `now()` into a `timestamp` column in the session's zone. On a server
 * set to Europe/Bucharest every default-filled time read back two or three hours late.
 * The container below runs in that zone, so a session that is not pinned shows the bug.
 */
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { defineRelations, sql } from 'drizzle-orm';
import { integer, pgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defineApp } from '@arki/dot/unit';
import { orThrow } from '@arki/failure';
import { ensure } from '@arki/schema';

import { db } from './dot.js';
import { createDb } from './factory.js';
import { initDb, initDbWithOptions } from './init.js';
import { instant } from './temporal.js';

const events = pgTable('events', {
  id: integer('id').primaryKey(),
  createdAt: instant('created_at', { withTimezone: false })
    .notNull()
    .default(sql`now()`),
});
const relations = defineRelations({ events });

const settingRows = z.object({ rows: z.tuple([z.object({ setting: z.string() })]) });

let container: StartedPostgreSqlContainer;
let url: string;
let nextId = 0;

/** How far a `now()`-filled `timestamp` read through `instant` lands from the real current moment. */
async function nowDefaultDriftMs(database: NodePgDatabase<typeof relations>): Promise<number> {
  nextId += 1;
  const before = Date.now();
  const [row] = await database.insert(events).values({ id: nextId }).returning();
  if (row === undefined) throw new Error('insert returned no row');
  return Math.abs(row.createdAt.epochMilliseconds - before);
}

async function sessionSetting(database: NodePgDatabase<typeof relations>, name: string): Promise<string> {
  const result = await database.execute(sql`select current_setting(${name}) as setting`);
  return ensure(result, settingRows).rows[0].setting;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine')
    .withCommand(['postgres', '-c', 'timezone=Europe/Bucharest'])
    .start();
  url = container.getConnectionUri();
  const raw = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await raw.query('create table events (id integer primary key, created_at timestamp not null default now())');
  } finally {
    await raw.end();
  }
}, 120_000);

afterAll(async () => {
  await container.stop();
});

describe('node-postgres sessions run in UTC', () => {
  it('the server itself is not in UTC, so an unpinned session would show the bug', async () => {
    const raw = new pg.Pool({ connectionString: url, max: 1 });
    try {
      const result = await raw.query('select current_setting($1) as setting', ['TimeZone']);
      expect(ensure(result, settingRows).rows[0].setting).toBe('Europe/Bucharest');
    } finally {
      await raw.end();
    }
  });

  it('initDb reads a now() default back as the current moment', async () => {
    const database = initDb(url, { relations });
    try {
      expect(await sessionSetting(database, 'TimeZone')).toBe('UTC');
      expect(await nowDefaultDriftMs(database)).toBeLessThan(5000);
    } finally {
      await database.$client.end();
    }
  });

  it('createDb reads a now() default back as the current moment', async () => {
    const database = createDb({ relations, url });
    try {
      expect(await nowDefaultDriftMs(database)).toBeLessThan(5000);
    } finally {
      await database.$client.end();
    }
  });

  it("initDbWithOptions pins UTC and still runs the caller's own verify hook", async () => {
    const database = initDbWithOptions(
      {
        connectionString: url,
        max: 1,
        verify: (client, done) => {
          client.query("set application_name = 'caller-hook'").then(
            () => {
              done();
            },
            (error: Error) => {
              done(error);
            },
          );
        },
      },
      { relations },
    );
    try {
      expect(await sessionSetting(database, 'application_name')).toBe('caller-hook');
      expect(await sessionSetting(database, 'TimeZone')).toBe('UTC');
      expect(await nowDefaultDriftMs(database)).toBeLessThan(5000);
    } finally {
      await database.$client.end();
    }
  });

  it('the Dot db plugin pins both the query pool and the session pool', async () => {
    const app = await orThrow(
      defineApp('db-session-time-zone')
        .infra(db({ relations, url: () => url }))
        .boot(),
    );
    try {
      expect(await nowDefaultDriftMs(app.services.db)).toBeLessThan(5000);
      const client = await app.services.sessionPool.connect();
      try {
        const result = await client.query("select current_setting('TimeZone') as setting");
        expect(ensure(result, settingRows).rows[0].setting).toBe('UTC');
      } finally {
        client.release();
      }
    } finally {
      await orThrow(app.dispose());
    }
  });
});
