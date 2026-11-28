/**
 * The PGlite session `@arki/db` opens runs in UTC, whatever the process time zone.
 *
 * Why: PGlite starts its one session in the process's zone, and Postgres fills
 * `now()` into a `timestamp` column in that zone. `instant(name, { withTimezone: false })`
 * reads the stored wall clock as UTC, so on a laptop set to Europe/Bucharest every
 * default-filled time read back two or three hours late.
 */
import { PGlite } from '@electric-sql/pglite';
import { defineRelations, sql } from 'drizzle-orm';
import { integer, pgTable } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { ensure } from '@arki/schema';

import { initDbRuntimeLocal, pinSessionToUtc } from './runtime-local.js';
import { instant } from './temporal.js';

const events = pgTable('events', {
  id: integer('id').primaryKey(),
  createdAt: instant('created_at', { withTimezone: false })
    .notNull()
    .default(sql`now()`),
});
const relations = defineRelations({ events });

const settingRows = z.object({ rows: z.tuple([z.object({ setting: z.string() })]) });

beforeAll(() => {
  // PGlite reads the process zone when it starts, so this must run before any instance opens.
  vi.stubEnv('TZ', 'Europe/Bucharest');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('PGlite sessions run in UTC', () => {
  it('the process zone is not UTC, so an unpinned session would show the bug', () => {
    expect(new Date().getTimezoneOffset()).not.toBe(0);
  });

  it('initDbRuntimeLocal reads a now() default back as the current moment', async () => {
    const local = await orThrow(initDbRuntimeLocal({ memory: true }, { relations }));
    try {
      await local.db.execute(
        sql`create table events (id integer primary key, created_at timestamp not null default now())`,
      );
      const zone = await local.db.execute(sql`select current_setting('TimeZone') as setting`);
      expect(ensure(zone, settingRows).rows[0].setting).toBe('UTC');

      const before = Date.now();
      const [row] = await local.db.insert(events).values({ id: 1 }).returning();
      if (row === undefined) throw new Error('insert returned no row');
      expect(Math.abs(row.createdAt.epochMilliseconds - before)).toBeLessThan(5000);
    } finally {
      await orThrow(local.close());
    }
  });

  it('pinSessionToUtc pins a PGlite the caller opened directly', async () => {
    const pglite = new PGlite('memory://');
    try {
      await pinSessionToUtc(pglite);
      const database = drizzle({ client: pglite, relations });
      await database.execute(
        sql`create table events (id integer primary key, created_at timestamp not null default now())`,
      );
      const before = Date.now();
      const [row] = await database.insert(events).values({ id: 1 }).returning();
      if (row === undefined) throw new Error('insert returned no row');
      expect(Math.abs(row.createdAt.epochMilliseconds - before)).toBeLessThan(5000);
    } finally {
      await pglite.close();
    }
  });
});
