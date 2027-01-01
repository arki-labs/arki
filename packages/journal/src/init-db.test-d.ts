/**
 * `initJournal({ db })` reads the app's database type from a value the app already has, so
 * no caller writes a type argument. Each of the three forms (the database, a function that
 * returns it, a Dot service handle) must give exactly the journal the old type-only chain
 * `initJournal.tx<AppTx>().db<AppDb>().create(...)` gave: the database type for effects' `ctx.db`,
 * `drain` and `worker`, and its Drizzle transaction type for every `tx`.
 */
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import { service } from '@arki/dot/unit';

import type { JournalDefinitions } from './api.js';
import type { DbHandle, RootDb } from './types.js';
import { initJournal } from './journal.js';
import { journalTables } from './pg.js';

const tables = journalTables();
const meta = z.object({ actorId: z.string() });
type Meta = typeof meta;
type AppDb = PgliteDatabase;
type AppTx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
/** What `initJournal.tx<AppTx>().db<AppDb>().create({ tables, meta })` returned, with the `events` default it was given (none: `'stored'`). */
type Typed = JournalDefinitions<Meta, AppTx, AppDb, 'stored'>;

declare const appDb: AppDb;
declare function getDb(): AppDb;
declare const appTx: AppTx;

describe('initJournal({ db })', () => {
  it('reads the database type from the database itself', () => {
    expectTypeOf(initJournal({ tables, meta, db: appDb })).toEqualTypeOf<Typed>();
  });

  it('reads it from a function that returns the database, without calling it', () => {
    expectTypeOf(initJournal({ tables, meta, db: getDb })).toEqualTypeOf<Typed>();
  });

  it('reads it from a Dot service handle such as `database.provides.db`', () => {
    const handle = service<AppDb>();
    expectTypeOf(initJournal({ tables, meta, db: handle })).toEqualTypeOf<Typed>();
  });

  it('keeps the structural types when no db is given', () => {
    expectTypeOf(initJournal({ tables, meta })).toEqualTypeOf<JournalDefinitions<Meta, DbHandle, RootDb>>();
  });

  it('types tx and ctx.db from db', () => {
    const j = initJournal({ tables, meta, db: getDb });
    j.command('peek', z.object({}), { writes: [] }, (_input, { tx }) => {
      expectTypeOf(tx).toEqualTypeOf<AppTx>();
    });
  });

  it('refuses a transaction: drain and worker need the root database', () => {
    // @ts-expect-error -- a transaction has `rollback()`, so it is not a root database
    initJournal({ tables, meta, db: appTx });
  });
});
