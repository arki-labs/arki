/** The transaction capability is in the types: only backends that can join a transaction have `publishIn`. */
/* eslint-disable failure/must-use -- type tests: nothing here runs, so no failure is ever dropped */
import type { AnyRelations, EmptyRelations } from 'drizzle-orm';
import type { LibSQLDatabase, LibSQLRunResult } from 'drizzle-orm/libsql';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgAsyncTransaction, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import type { SQLiteAsyncTransaction } from 'drizzle-orm/sqlite-core';
import { Redis } from 'ioredis';
import pg from 'pg';
import { expectTypeOf, test } from 'vitest';

import type { Failure } from '@arki/failure';

import type { PublishFailure, PubSub, SubscribeFailure, Unsubscribe } from './index.js';
import { memoryPubSub } from './memory.js';
import { pgPubSub } from './pg/index.js';
import { redisPubSub } from './redis/index.js';
import { sqlitePubSub } from './sqlite/index.js';

declare const pgDb: PgliteDatabase;
declare const sqliteDb: LibSQLDatabase;
declare const nodePgDb: NodePgDatabase;

test('redis has no publishIn', () => {
  const pubsub = redisPubSub({ client: new Redis() });
  expectTypeOf(pubsub).toEqualTypeOf<PubSub>();
  // @ts-expect-error -- Redis cannot join a database transaction
  void pubsub.publishIn;
});

test('memory has no publishIn', () => {
  const pubsub = memoryPubSub();
  expectTypeOf(pubsub).toEqualTypeOf<PubSub>();
  // @ts-expect-error -- memory cannot join a database transaction
  void pubsub.publishIn;
});

test("subscribe fits @arki/journal's WakeListener with no adapter, its failures included", () => {
  // journal: `type WakeListener = (onMessage: (payload: string) => void) => Unlisten | Failure | Promise<Unlisten | Failure>`,
  // `type Unlisten = () => void | Promise<void>`.
  type Unlisten = () => void | Promise<void>;
  type WakeListener = (onMessage: (payload: string) => void) => Unlisten | Failure | Promise<Unlisten | Failure>;
  const memory = memoryPubSub();
  const listen = (onMessage: (payload: string) => void) => memory.subscribe('wake', onMessage);
  expectTypeOf(listen).toExtend<WakeListener>();
  const pgBacked = pgPubSub({ pool: new pg.Pool() });
  const listenPg = (onMessage: (payload: string) => void) => pgBacked.subscribe('wake', onMessage);
  expectTypeOf(listenPg).toExtend<WakeListener>();
});

test('every backend returns the same failure codes, inferred from the definitions', () => {
  // Why: code that checks a pubsub result must move between backends unchanged.
  expectTypeOf<PublishFailure['code']>().toEqualTypeOf<
    'pubsub.invalid_channel' | 'pubsub.payload_too_large' | 'pubsub.publish_failed'
  >();
  expectTypeOf<SubscribeFailure['code']>().toEqualTypeOf<'pubsub.invalid_channel' | 'pubsub.subscribe_failed'>();
  const pgBacked = pgPubSub({ pool: new pg.Pool() });
  const sqliteBacked = sqlitePubSub({ db: sqliteDb });
  const redisBacked = redisPubSub({ client: new Redis() });
  const memory = memoryPubSub();
  for (const pubsub of [pgBacked, sqliteBacked, redisBacked, memory]) {
    expectTypeOf(pubsub.publish('wake', 'x')).resolves.toEqualTypeOf<void | PublishFailure>();
    expectTypeOf(pubsub.subscribe('wake', () => null)).resolves.toEqualTypeOf<Unsubscribe | SubscribeFailure>();
  }
  void pgDb.transaction(tx => {
    expectTypeOf(pgBacked.publishIn(tx, 'wake', 'x')).resolves.toEqualTypeOf<void | PublishFailure>();
    return Promise.resolve();
  });
  void sqliteDb.transaction(tx => {
    expectTypeOf(sqliteBacked.publishIn(tx, 'wake', 'x')).resolves.toEqualTypeOf<void | PublishFailure>();
    return Promise.resolve();
  });
});

test("sqlitePubSub's publishIn takes the database's own transaction type, inferred", () => {
  const pubsub = sqlitePubSub({ db: sqliteDb });
  expectTypeOf<Parameters<typeof pubsub.publishIn>[0]>().toEqualTypeOf<
    SQLiteAsyncTransaction<'async', LibSQLRunResult, EmptyRelations>
  >();
  void sqliteDb.transaction(tx => pubsub.publishIn(tx, 'orders', 'ord_1'));
  // @ts-expect-error -- a Postgres transaction cannot write the SQLite table
  void pgDb.transaction(tx => pubsub.publishIn(tx, 'orders', 'ord_1'));
  // @ts-expect-error -- a Postgres database is not a SQLite one
  void sqlitePubSub({ db: pgDb });
});

test("pgPubSub's publishIn takes any Drizzle Postgres transaction, never a database or a SQLite one", () => {
  const pubsub = pgPubSub({ pool: new pg.Pool() });
  expectTypeOf<Parameters<typeof pubsub.publishIn>[0]>().toEqualTypeOf<
    PgAsyncTransaction<PgQueryResultHKT, AnyRelations>
  >();
  void pgDb.transaction(tx => pubsub.publishIn(tx, 'orders', 'ord_1'));
  void nodePgDb.transaction(tx => pubsub.publishIn(tx, 'orders', 'ord_1'));
  // @ts-expect-error -- a root database sends at once; only a transaction defers to commit
  void pubsub.publishIn(pgDb, 'orders', 'ord_1');
  // @ts-expect-error -- a SQLite transaction cannot run pg_notify
  void sqliteDb.transaction(tx => pubsub.publishIn(tx, 'orders', 'ord_1'));
});
