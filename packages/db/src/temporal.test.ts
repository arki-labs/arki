import { PGlite } from '@electric-sql/pglite';
import { defineRelations, eq, gte, sql } from 'drizzle-orm';
import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { instant as toInstant, plainDate as toPlainDate } from '@arki/date/core';

import { UnexpectedFailure } from '@arki/failure';

import { StoredValueUnreadable } from './errors.js';
import {
  instant,
  instantFromDriver,
  instantToDriver,
  plainDate,
  plainDateFromDriver,
  plainDateToDriver,
} from './temporal.js';

describe('driver text parsing', () => {
  it('reads every offset form Postgres prints for timestamptz', () => {
    expect(instantFromDriver('2026-05-20 10:30:00+03').toString()).toBe('2026-05-20T07:30:00Z');
    expect(instantFromDriver('2026-05-20 10:30:00.123456+05:30').toString()).toBe('2026-05-20T05:00:00.123456Z');
    // Historic local mean time has a seconds offset.
    expect(instantFromDriver('1890-01-01 00:00:00+01:44:24').toString()).toBe('1889-12-31T22:15:36Z');
    // Relational queries return JSON with a `T` separator.
    expect(instantFromDriver('2026-05-20T07:30:00+00:00').toString()).toBe('2026-05-20T07:30:00Z');
  });

  it('reads timestamp-without-zone text as UTC, the way Drizzle does', () => {
    expect(instantFromDriver('2026-05-20 07:30:00.25').toString()).toBe('2026-05-20T07:30:00.25Z');
  });

  it('accepts the Date objects Bun SQL returns for raw selections', () => {
    // Measured on Bun 1.4.2 + Postgres 17, identical under every process and session zone.
    expect(instantFromDriver(new Date('2026-03-29T00:30:00.123Z')).toString()).toBe('2026-03-29T00:30:00.123Z');
    expect(plainDateFromDriver(new Date('2026-03-29T00:00:00.000Z')).toString()).toBe('2026-03-29');
  });

  // Postgres has no year 0 and writes `… BC`; ISO counts 1 BC as year 0, so 44 BC is ISO -43.
  it('reads BC dates and timestamps into signed ISO years, one off from the BC number', () => {
    expect(plainDateFromDriver('0044-03-15 BC').toString()).toBe('-000043-03-15');
    expect(plainDateFromDriver('0001-12-31 BC').toString()).toBe('0000-12-31');
    expect(instantFromDriver('0486-01-01 00:00:00+00 BC').toString()).toBe('-000485-01-01T00:00:00Z');
    // The offset comes before ` BC`, here a local mean time with seconds.
    expect(instantFromDriver('0486-01-01 01:44:24+01:44:24 BC').toString()).toBe('-000485-01-01T00:00:00Z');
    expect(instantFromDriver('0486-01-01 00:00:00.5 BC').toString()).toBe('-000485-01-01T00:00:00.5Z');
  });

  it('writes years before 1 as Postgres BC text and leaves later years alone', () => {
    expect(plainDateToDriver(toPlainDate('-000043-03-15'))).toBe('0044-03-15 BC');
    expect(plainDateToDriver(toPlainDate('0000-12-31'))).toBe('0001-12-31 BC');
    expect(plainDateToDriver(toPlainDate('0001-01-01'))).toBe('0001-01-01');
    expect(instantToDriver(toInstant('-000485-01-01T00:00:00Z'))).toBe('0486-01-01T00:00:00Z BC');
    expect(instantToDriver(toInstant('2026-05-20T07:30:00Z'))).toBe('2026-05-20T07:30:00Z');
  });

  it('refuses values Temporal cannot hold with the typed StoredValueUnreadable failure, never a raw RangeError', () => {
    for (const read of [
      () => instantFromDriver('infinity'),
      () => instantFromDriver('garbage'),
      () => plainDateFromDriver('garbage BC'),
      () => plainDateFromDriver('infinity'),
    ]) {
      let thrown: unknown;
      try {
        read();
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(UnexpectedFailure);
      expect(thrown).not.toBeInstanceOf(RangeError);
      expect(thrown).toMatchObject({ code: StoredValueUnreadable.code });
    }
    expect(StoredValueUnreadable.is((() => { try { return instantFromDriver('infinity'); } catch (error) { return error instanceof UnexpectedFailure ? error.failure : error; } })())).toBe(true);
  });
});

// A real Postgres engine: the columns must round-trip through the actual wire format, defaults and filters.
const events = pgTable('temporal_events', {
  id: text('id').primaryKey(),
  day: plainDate('day').notNull(),
  at: instant('at').notNull(),
  legacyAt: instant('legacy_at', { withTimezone: false }).notNull(),
  createdAt: instant('created_at')
    .default(sql`now()`)
    .notNull(),
  // A built-in column on the same table, to prove the custom ones leave it alone.
  builtIn: timestamp('built_in', { withTimezone: true }).notNull(),
});

describe('columns on PGlite', () => {
  const client = new PGlite();
  const db = drizzle({ client });

  beforeAll(async () => {
    // A non-UTC session zone: timestamptz text then carries +03/+02 offsets, exercising the parser.
    await db.execute(sql`SET TIME ZONE 'Europe/Bucharest'`);
    await db.execute(sql`
      CREATE TABLE temporal_events (
        id text PRIMARY KEY,
        day date NOT NULL,
        at timestamp with time zone NOT NULL,
        legacy_at timestamp NOT NULL,
        created_at timestamp with time zone DEFAULT now() NOT NULL,
        built_in timestamp with time zone NOT NULL
      )
    `);
  });

  afterAll(async () => {
    await client.close();
  });

  it('round-trips dates and instants exactly', async () => {
    const at = toInstant('2026-03-29T00:30:00.123456Z'); // 02:30 → 03:30 across the Bucharest DST jump
    await db.insert(events).values({
      id: 'a',
      day: toPlainDate('2026-03-29'),
      at,
      legacyAt: at,
      builtIn: new Date('2026-03-29T00:30:00Z'),
    });
    const [row] = await db.select().from(events);
    expect(row?.day.toString()).toBe('2026-03-29');
    expect(row?.at.equals(at)).toBe(true);
    expect(row?.legacyAt.equals(at)).toBe(true);
    expect(row?.createdAt).toBeInstanceOf(toInstant('2026-01-01T00:00:00Z').constructor);
    expect(row?.builtIn).toBeInstanceOf(Date);
  });

  // Ancient authors: the codec must agree with Postgres on the BC year, not be one off.
  it('round-trips BC dates and instants, and Postgres stores the BC year it was given', async () => {
    const at = toInstant('-000485-06-01T12:00:00Z');
    await db.insert(events).values({
      id: 'bc',
      day: toPlainDate('-000043-03-15'),
      at,
      legacyAt: at,
      builtIn: new Date('2026-03-29T00:30:00Z'),
    });
    const [row] = await db.select().from(events).where(eq(events.id, 'bc'));
    expect(row?.day.toString()).toBe('-000043-03-15');
    expect(row?.at.equals(at)).toBe(true);
    expect(row?.legacyAt.equals(at)).toBe(true);
    const stored = await db.execute<{ day: string; legacy: string }>(
      sql`SELECT day::text AS day, legacy_at::text AS legacy FROM temporal_events WHERE id = 'bc'`,
    );
    expect(stored.rows[0]).toEqual({ day: '0044-03-15 BC', legacy: '0486-06-01 12:00:00 BC' });
    await db.delete(events).where(eq(events.id, 'bc'));
  });

  it('stores the UTC wall clock in a timestamp-without-zone column', async () => {
    const result = await db.execute<{ text: string }>(sql`SELECT legacy_at::text AS text FROM temporal_events`);
    expect(result.rows[0]?.text).toBe('2026-03-29 00:30:00.123456');
  });

  it('binds Temporal values through eq and gte, as repositories do', async () => {
    const at = toInstant('2026-03-29T00:30:00.123456Z');
    expect(await db.select({ id: events.id }).from(events).where(eq(events.at, at))).toEqual([{ id: 'a' }]);
    expect(await db.select({ id: events.id }).from(events).where(gte(events.legacyAt, at))).toEqual([{ id: 'a' }]);
    expect(
      await db
        .select({ id: events.id })
        .from(events)
        .where(gte(events.legacyAt, toInstant('2026-03-29T00:30:01Z'))),
    ).toEqual([]);
    expect(
      await db
        .select({ id: events.id })
        .from(events)
        .where(eq(events.day, toPlainDate('2026-03-29'))),
    ).toEqual([{ id: 'a' }]);
  });
});

// Relational queries return nested rows as JSON, a different path from plain selects.
const owners = pgTable('temporal_owners', {
  id: text('id').primaryKey(),
  joinedOn: plainDate('joined_on').notNull(),
  seenAt: instant('seen_at').notNull(),
  legacySeenAt: instant('legacy_seen_at', { withTimezone: false }).notNull(),
});
const visits = pgTable('temporal_visits', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  at: instant('at').notNull(),
});
const relations = defineRelations({ owners, visits }, r => ({
  owners: { visits: r.many.visits({ from: r.owners.id, to: r.visits.ownerId }) },
  visits: { owner: r.one.owners({ from: r.visits.ownerId, to: r.owners.id }) },
}));

describe('columns in relational queries on PGlite', () => {
  const client = new PGlite();
  const db = drizzle({ client, relations });
  const seenAt = toInstant('2026-10-25T00:30:00.5Z'); // inside the Bucharest fall-back fold

  beforeAll(async () => {
    await db.execute(sql`SET TIME ZONE 'Europe/Bucharest'`);
    await db.execute(sql`
      CREATE TABLE temporal_owners (
        id text PRIMARY KEY,
        joined_on date NOT NULL,
        seen_at timestamp with time zone NOT NULL,
        legacy_seen_at timestamp NOT NULL
      )
    `);
    await db.execute(
      sql`CREATE TABLE temporal_visits (id text PRIMARY KEY, owner_id text NOT NULL, at timestamp with time zone NOT NULL)`,
    );
    await db.insert(owners).values({ id: 'o', joinedOn: toPlainDate('2026-02-28'), seenAt, legacySeenAt: seenAt });
    await db.insert(visits).values({ id: 'v', ownerId: 'o', at: seenAt });
  });

  afterAll(async () => {
    await client.close();
  });

  it('reads nested one and many relations as Temporal values', async () => {
    const visit = await db.query.visits.findFirst({ with: { owner: true } });
    expect(visit?.at.equals(seenAt)).toBe(true);
    expect(visit?.owner?.joinedOn.toString()).toBe('2026-02-28');
    expect(visit?.owner?.seenAt.equals(seenAt)).toBe(true);
    expect(visit?.owner?.legacySeenAt.equals(seenAt)).toBe(true);

    const owner = await db.query.owners.findFirst({ with: { visits: true } });
    expect(owner?.visits[0]?.at.equals(seenAt)).toBe(true);
  });
});
