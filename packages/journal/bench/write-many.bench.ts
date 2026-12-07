import { sql } from 'drizzle-orm';
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { compare, defineSuite } from '@arki/bench';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

// Speed of a bulk create: 1,000 new entities, one event each, in one transaction.
// Run: `bun run bench` (explore) or `bun run bench --profile publish --write-readme`.
//
// `writeMany` is the baseline. The variant is the same work through a loop of `write`, the path a
// bulk rebuild took before `writeMany`. The hand-written minimum inserts the event rows and the
// entity rows with one statement each: no append lock, no seq stamp, no row lock, no schema
// checks, no reducer and no jobs, so it does less and is shown as `differs`, never ranked.
// Every case must leave `count` rows and `count` events, each event at version 1.

const tables = journalTables();
const books = pgTable('books', {
  id: varchar('id', { length: 64 }).primaryKey(),
  title: varchar('title', { length: 256 }).notNull(),
  version: integer('version').notNull().default(0),
});
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });
const BookAdded = j.event('BookAdded', z.object({ title: z.string().min(1) }));
const book = j.entity('book', books).create(BookAdded, e => ({ title: e.data.title }));
const journal = j.compose({});
const meta = { actorId: 'bench' };

type Db = Awaited<ReturnType<typeof openJournalDb>>['db'];
let pending: Promise<Db> | undefined;
const environment = (): Promise<Db> => (pending ??= openJournalDb({ ...tables, books }).then(opened => opened.db));

/** Fresh ids for every call: each run creates new entities, as a rebuild does. */
let runs = 0;
const idsFor = (count: number): string[] => {
  runs += 1;
  return Array.from({ length: count }, (_, n) => `bk_${String(runs)}_${String(n)}`);
};

/** What one call left: the rows and the events of its ids. Must be `count` of each, all at version 1. */
async function written(db: Db, prefix: string): Promise<string> {
  const [rows] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(books)
    .where(sql`${books.id} like ${`${prefix}%`} and ${books.version} = 1`);
  const [events] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tables.events)
    .where(sql`${tables.events.entityId} like ${`${prefix}%`} and ${tables.events.version} = 1`);
  return JSON.stringify({ rows: rows?.n, events: events?.n });
}

type Input = { readonly count: number; readonly title: string };
const prefixOf = (ids: readonly string[]): string => `${(ids[0] ?? '').split('_').slice(0, 2).join('_')}_`;

async function viaWriteMany(db: Db, input: Input): Promise<string> {
  const ids = idsFor(input.count);
  orThrow(
    await db.transaction(tx =>
      journal.writeMany(tx, book, {
        meta,
        items: ids.map(id => ({ id, events: () => [BookAdded({ title: input.title })] })),
      }),
    ),
  );
  return written(db, prefixOf(ids));
}

async function viaWriteLoop(db: Db, input: Input): Promise<string> {
  const ids = idsFor(input.count);
  await db.transaction(async tx => {
    for (const id of ids)
      orThrow(await journal.write(tx, book, id, { meta, events: () => [BookAdded({ title: input.title })] }));
  });
  return written(db, prefixOf(ids));
}

/** The minimum: one insert of every event row, one insert of every entity row. */
async function viaRawInserts(db: Db, input: Input): Promise<string> {
  const ids = idsFor(input.count);
  await db.transaction(async tx => {
    await tx.insert(tables.events).values(
      ids.map(id => ({
        id: `evt_${id}`,
        kind: 'book',
        entityId: id,
        version: 1,
        type: 'BookAdded',
        data: { title: input.title },
        meta,
      })),
    );
    await tx.insert(books).values(ids.map(id => ({ id, title: input.title, version: 1 })));
  });
  return written(db, prefixOf(ids));
}

const inputs: Input[] = [
  { count: 1000, title: 'War and Peace' },
  { count: 1000, title: 'Anna Karenina' },
];

export default defineSuite({
  id: '@arki/journal/write-many',
  intro:
    'A bulk create: 1,000 new entities with one event each, in one transaction on an in-memory PGlite. `writeMany` against the same work through a loop of `write`, and against the hand-written minimum of two inserts.',
  notes: [
    'PGlite has one connection and no network, so a round trip costs far less than on a real server. On Postgres over a socket the gap per statement grows with the round trip.',
    'Ids differ on every call, so every case creates new rows; the tables grow while the bench runs.',
    'Event ids, correlation ids and job ids are generated per event in both journal cases, the same way.',
  ],
  groups: [
    compare<Input>({
      id: 'bulk-create',
      title: 'Create 1,000 entities with one event each, in one transaction',
      contract: {
        id: 'journal-bulk-create/v1',
        description: 'every id gets one row and one event at version 1, committed together',
      },
      inputs,
      expected: input => JSON.stringify({ rows: input.count, events: input.count }),
      mode: 'async',
      baseline: 'writeMany',
      cases: c => ({
        writeMany: c({
          label: '@arki/journal writeMany (statements per call)',
          package: '@arki/journal',
          setup: input => ({ environment: environment(), input }),
          run: async ({ environment: env, input }) => viaWriteMany(await env, input),
        }),
        writeLoop: c({
          label: '@arki/journal write, once per entity',
          package: '@arki/journal',
          variant: true,
          setup: input => ({ environment: environment(), input }),
          run: async ({ environment: env, input }) => viaWriteLoop(await env, input),
        }),
        rawInserts: c({
          label: 'hand-written: one insert of the events, one of the rows',
          package: 'drizzle-orm',
          differs: 'no append lock, seq stamp, row lock, schema check, reducer or jobs',
          setup: input => ({ environment: environment(), input }),
          run: async ({ environment: env, input }) => viaRawInserts(await env, input),
        }),
      }),
    }),
  ],
});
