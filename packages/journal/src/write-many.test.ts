/**
 * `journal.writeMany` on PGlite: many entities of one kind in one savepoint, with statements per
 * call. It must store exactly what a loop of `write` stores, refuse all or nothing, and keep
 * every per-event duty (inline projections, effect jobs, the wake, forward jobs).
 */
import type { PGlite } from '@electric-sql/pglite';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { and, asc, eq, inArray, like, sql } from 'drizzle-orm';
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { Failure, SchemaFailure } from '@arki/failure';
import { InvalidInput, orThrow } from '@arki/failure';

import type { WriteManyItem } from './api.js';
import type { ForwardedLog } from './event-log.js';
import type { OrderId } from './test-support.js';
import type { DbHandle, EventsOf, PendingOf } from './types.js';
import { BATCH_LIMIT } from './index.js';
import { initJournal } from './journal.js';
import { createBuiltInEventLog } from './store.js';
import {
  customerOrderCounts,
  j,
  meta,
  order,
  OrderCancelled,
  OrderNoted,
  OrderPaid,
  OrderPlaced,
  orders,
  tables,
} from './test-support.js';
import { openJournalDb } from './testing.js';

/** A handle is unique across members: a constraint only the row knows. */
const members = pgTable('members', {
  id: varchar('id', { length: 64 }).primaryKey(),
  handle: varchar('handle', { length: 64 }).notNull().unique(),
  version: integer('version').notNull().default(0),
});
const MemberJoined = j.event('MemberJoined', z.object({ handle: z.string().min(1) }));
const member = j.entity('member', members).create(MemberJoined, e => ({ handle: e.data.handle }));
const guestOrder = j
  .entity('guest-order', orders, { events: 'transient' })
  .create(OrderPlaced, e => ({ customerId: e.data.customerId, total: e.data.total, status: 'placed' }));

/** Sees every row of the call: inline projections run after all rows are saved. */
const rowsSeen: number[] = [];
const counts = j.projection('counts', order, {
  OrderPlaced: async (tx, e) => {
    const [seen] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.customerId, e.data.customerId));
    rowsSeen.push(seen?.n ?? 0);
    await tx
      .insert(customerOrderCounts)
      .values({ customerId: e.data.customerId, placed: 1 })
      .onConflictDoUpdate({
        target: customerOrderCounts.customerId,
        set: { placed: sql`${customerOrderCounts.placed} + 1` },
      });
  },
});
const receipt = j.effect('receipt', order, {
  OrderPlaced: () => {
    /* queued only; never run here */
  },
});
const journal = j.compose({});
const busy = j.compose({ projections: [counts], effects: [receipt] });

let db: PgliteDatabase;
let client: PGlite;
let loopDb: PgliteDatabase;
let loopClient: PGlite;
let storeDb: PgliteDatabase;
let storeClient: PGlite;

beforeAll(async () => {
  ({ db, client } = await openJournalDb({ ...tables, orders, customerOrderCounts, members }));
  ({ db: loopDb, client: loopClient } = await openJournalDb({ ...tables, orders, customerOrderCounts, members }));
  ({ db: storeDb, client: storeClient } = await openJournalDb({ ...tables }));
});
afterAll(async () => {
  await client.close();
  await loopClient.close();
  await storeClient.close();
});

type OrderEvents = EventsOf<typeof order>;
/** An order item that may also return a failure, as a rule can. */
type OrderItem = WriteManyItem<
  typeof orders,
  OrderEvents,
  DbHandle,
  readonly (PendingOf<OrderEvents> | SchemaFailure)[] | Failure
>;

const placed = (customerId: string) => OrderPlaced({ customerId, total: 10 });
const place = (on: PgliteDatabase, id: OrderId, customerId = 'cus_seed') =>
  on.transaction(tx => journal.write(tx, order, id, { meta, events: () => [placed(customerId)] }));

const eventsOf = (on: PgliteDatabase, ids: readonly string[]) =>
  on
    .select({
      kind: tables.events.kind,
      entityId: tables.events.entityId,
      version: tables.events.version,
      type: tables.events.type,
      data: tables.events.data,
      meta: tables.events.meta,
      schemaVersion: tables.events.schemaVersion,
    })
    .from(tables.events)
    .where(inArray(tables.events.entityId, [...ids]))
    .orderBy(asc(tables.events.entityId), asc(tables.events.version));
const rowsOf = (on: PgliteDatabase, ids: readonly OrderId[]) =>
  on.select().from(orders).where(inArray(orders.id, [...ids])).orderBy(asc(orders.id));

describe('writeMany stores what a loop of write stores', () => {
  it('mixed creates, updates, a delete-then-recreate, a recreate after delete and a row at version 0', async () => {
    // Why: writeMany is a faster path to the same history. Any drift (a version base, the
    // "row at version 0 starts at 2" rule, a recreate) would make replay disagree with the rows.
    const ids: OrderId[] = ['ord_e1', 'ord_e2', 'ord_e3', 'ord_e4', 'ord_e5', 'ord_e6', 'ord_e7'];
    for (const on of [db, loopDb]) {
      orThrow(await place(on, 'ord_e1'));
      orThrow(await place(on, 'ord_e2'));
      orThrow(await place(on, 'ord_e3'));
      orThrow(
        await on.transaction(tx =>
          journal.write(tx, order, 'ord_e3', { meta, events: () => [OrderCancelled({ reason: 'gone' })] }),
        ),
      );
      orThrow(await place(on, 'ord_e4'));
      // A row from before the journal: version 0, no history.
      await on.insert(orders).values({ id: 'ord_e5', customerId: 'legacy', total: 7, status: 'placed' });
    }
    const items: OrderItem[] = [
      { id: 'ord_e7', events: () => [placed('cus_new'), OrderNoted({ note: 'gift' })] },
      { id: 'ord_e1', events: () => [OrderPaid({ amount: 10 })] },
      { id: 'ord_e2', expectedVersion: 1, events: () => [OrderNoted({ note: 'late' })] },
      { id: 'ord_e3', events: () => [placed('cus_back')] },
      { id: 'ord_e4', events: () => [OrderCancelled({ reason: 'redo' }), placed('cus_redo')] },
      { id: 'ord_e5', events: () => [OrderPaid({ amount: 7 })] },
      { id: 'ord_e6', events: () => [] },
    ];

    const many = orThrow(await db.transaction(tx => journal.writeMany(tx, order, { meta, items })));
    const loop = [];
    for (const item of items)
      loop.push(
        orThrow(
          await loopDb.transaction(tx =>
            journal.write(tx, order, item.id, { meta, events: item.events, expectedVersion: item.expectedVersion }),
          ),
        ),
      );

    expect(await rowsOf(db, ids)).toEqual(await rowsOf(loopDb, ids));
    expect(await eventsOf(db, ids)).toEqual(await eventsOf(loopDb, ids));
    const shape = (results: typeof many) =>
      results.map(({ row, events }) => ({ row, events: events.map(e => [e.entityId, e.version, e.type, e.data]) }));
    expect(shape(many)).toEqual(shape(loop));
    // The rules the scenario exists for: version 0 starts at 2, a recreate continues the log.
    expect(many[5]?.events.map(e => e.version)).toEqual([2]);
    expect(many[3]?.events.map(e => e.version)).toEqual([3]);
    expect(many[6]).toEqual({ row: null, events: [] });
  });
});

describe('writeMany is all or nothing', () => {
  const refusals: readonly [string, OrderItem, (outcome: Promise<unknown>) => Promise<void>][] = [
    [
      'a failure events returns',
      { id: 'ord_r0', events: () => InvalidInput({ issues: [{ message: 'not today' }] }) },
      async outcome => {
        await expect(outcome).resolves.toMatchObject({ code: InvalidInput.code });
      },
    ],
    [
      'a SchemaFailure in the events',
      { id: 'ord_r0', events: () => [OrderPlaced({ customerId: '', total: 1 })] },
      async outcome => {
        await expect(outcome).resolves.toMatchObject({ code: InvalidInput.code });
      },
    ],
    [
      'a stale expectedVersion',
      { id: 'ord_r0', expectedVersion: 4, events: () => [OrderPaid({ amount: 1 })] },
      async outcome => {
        await expect(outcome).rejects.toMatchObject({ code: 'CONFLICT', entityId: 'ord_r0' });
      },
    ],
    [
      'a create on a row that exists',
      { id: 'ord_r0', events: () => [placed('cus_again')] },
      async outcome => {
        await expect(outcome).rejects.toMatchObject({ code: 'ROW_EXISTS', entityId: 'ord_r0' });
      },
    ],
  ];

  it.each(refusals)('%s in the middle item leaves nothing from any item', async (_name, refused, expectOutcome) => {
    // Why: a bulk rebuild that half-applies cannot be retried safely. The refusal must come back
    // as write gives it, naming the item, and the items before and after it must be gone too.
    const ids: OrderId[] = ['ord_r1', 'ord_r2'];
    await db.delete(orders).where(inArray(orders.id, ['ord_r0', ...ids]));
    await db.delete(tables.events).where(inArray(tables.events.entityId, ['ord_r0', ...ids]));
    orThrow(await place(db, 'ord_r0'));
    const outcome = db.transaction(tx =>
      journal.writeMany(tx, order, {
        meta,
        items: [
          { id: 'ord_r1', events: () => [placed('cus_r')] },
          refused,
          { id: 'ord_r2', events: () => [placed('cus_r')] },
        ],
      }),
    );
    await expectOutcome(outcome);
    expect(await rowsOf(db, ids)).toEqual([]);
    expect(await eventsOf(db, ids)).toEqual([]);
    const [untouched] = await rowsOf(db, ['ord_r0']);
    expect(untouched?.version).toBe(1);
  });

  it('a unique violation on the insert of new rows is CONFLICT naming the batch, and nothing stays', async () => {
    // Why: one multi-row insert cannot say which row hit the constraint. The caller still gets the
    // journal's code, and the log keeps no events for rows that were never saved.
    const taken = db.transaction(tx =>
      journal.writeMany(tx, member, {
        meta,
        items: [
          { id: 'm-1', events: () => [MemberJoined({ handle: 'ada' })] },
          { id: 'm-2', events: () => [MemberJoined({ handle: 'ada' })] },
        ],
      }),
    );
    await expect(taken).rejects.toMatchObject({ code: 'CONFLICT', entityId: 'm-1 and 1 more' });
    expect(await db.select().from(members)).toEqual([]);
    expect(await db.select().from(tables.events).where(eq(tables.events.kind, 'member'))).toEqual([]);
  });

  it('refuses one id twice and more than BATCH_LIMIT items with InvalidInput, before any events run', async () => {
    // Why: a duplicate would fold one entity twice from the same row; a huge call holds the
    // append lock for everyone. Both are caller mistakes, caught before the database is touched.
    let ran = 0;
    const item = (id: OrderId): OrderItem => ({
      id,
      events: () => {
        ran += 1;
        return [placed('cus_d')];
      },
    });
    const twice = await journal.writeMany(db, order, { meta, items: [item('ord_d1'), item('ord_d1')] });
    expect(twice).toMatchObject({ code: InvalidInput.code });
    const tooMany = await journal.writeMany(db, order, {
      meta,
      items: Array.from({ length: BATCH_LIMIT + 1 }, (_, n) => item(`ord_d${n}`)),
    });
    expect(tooMany).toMatchObject({ code: InvalidInput.code });
    expect(ran).toBe(0);
    expect(await db.select().from(orders).where(like(orders.id, 'ord_d%'))).toEqual([]);
    expect(await journal.writeMany(db, order, { meta, items: [] })).toEqual([]);
  });
});

describe('writeMany keeps every per-event duty', () => {
  it('runs the inline projection for every event after all rows are saved, and queues one job per event', async () => {
    // Why: read models and effects must not notice that events arrived in a batch, apart from the
    // documented order: a projection sees every row of the call already saved.
    rowsSeen.length = 0;
    const items = (['ord_p1', 'ord_p2', 'ord_p3'] as const).map(id => ({ id, events: () => [placed('cus_p')] }));
    orThrow(await db.transaction(tx => busy.writeMany(tx, order, { meta, items })));
    expect(rowsSeen).toEqual([3, 3, 3]);
    const [count] = await db.select().from(customerOrderCounts).where(eq(customerOrderCounts.customerId, 'cus_p'));
    expect(count?.placed).toBe(3);
    const jobs = await db
      .select({ seq: tables.jobs.eventSeq })
      .from(tables.jobs)
      .where(eq(tables.jobs.effect, 'receipt'));
    const placedSeqs = await db
      .select({ seq: tables.events.seq })
      .from(tables.events)
      .where(inArray(tables.events.entityId, ['ord_p1', 'ord_p2', 'ord_p3']));
    expect(jobs.map(job => job.seq).toSorted()).toEqual(placedSeqs.map(event => event.seq).toSorted());
  });

  it('sends one wake for the call, covering the seqs of every item', async () => {
    // Why: the worker reads the announced seq range. One wake per call is the point of the batch;
    // a range that missed an item would leave an async projection waiting for the poll.
    const heard: string[] = [];
    const unlisten = await client.listen(journal.wakeChannel, payload => heard.push(payload));
    const written = orThrow(
      await db.transaction(tx =>
        journal.writeMany(tx, order, {
          meta,
          items: [
            { id: 'ord_w1', events: () => [placed('cus_w')] },
            { id: 'ord_w2', events: () => [placed('cus_w'), OrderPaid({ amount: 10 })] },
          ],
        }),
      ),
    );
    await new Promise(resolve => setTimeout(resolve, 50));
    await unlisten();
    const seqs = written.flatMap(result => result.events.map(event => event.seq));
    expect(heard).toEqual([JSON.stringify({ from: Math.min(...seqs), to: Math.max(...seqs) })]);
  });

  it('writes transient rows with no log events, and returns their events', async () => {
    const written = orThrow(
      await db.transaction(tx =>
        journal.writeMany(tx, guestOrder, {
          meta,
          items: [
            { id: 'ord_t1', events: () => [placed('cus_t')] },
            { id: 'ord_t2', events: () => [placed('cus_t')] },
          ],
        }),
      ),
    );
    expect(written.map(result => result.events.map(event => event.version))).toEqual([[1], [1]]);
    expect(await rowsOf(db, ['ord_t1', 'ord_t2'])).toHaveLength(2);
    expect(await db.select().from(tables.events).where(eq(tables.events.kind, 'guest-order'))).toEqual([]);
  });

  it('queues one forward job per forwarded entity, each at its own stream position', async () => {
    // Why: a log that cannot join the transaction gets its events from the jobs. Each entity's
    // stream must start where its own history ends, not where another item's does.
    const builtIn = createBuiltInEventLog({ tables });
    const remoteLog: ForwardedLog = {
      canJoinTransaction: false,
      stream: (kind, entityId, filter) => builtIn.bind(storeDb).stream(kind, entityId, filter),
      highestVersion: (kind, entityId) => builtIn.bind(storeDb).highestVersion(kind, entityId),
      append: batch => builtIn.bind(storeDb).append(batch),
    };
    const jf = initJournal({ tables, meta: z.object({ actorId: z.string().min(1) }) });
    const remote = jf
      .entity('remote-order', orders, { events: remoteLog })
      .create(OrderPlaced, e => ({ customerId: e.data.customerId, total: e.data.total, status: 'placed' }))
      .on(OrderPaid, () => ({ status: 'paid' }));
    const forwarding = jf.compose({});
    orThrow(
      await db.transaction(tx =>
        forwarding.write(tx, remote, 'ord_f1', { meta, events: () => [placed('cus_f')] }),
      ),
    );
    orThrow(
      await db.transaction(tx =>
        forwarding.writeMany(tx, remote, {
          meta,
          // One callback for every item, as a bulk caller writes it: a create where there is no row.
          items: (['ord_f1', 'ord_f2'] as const).map(id => ({
            id,
            events: (row: unknown) => (row === null ? [placed('cus_f')] : [OrderPaid({ amount: 10 })]),
          })),
        }),
      ),
    );
    const forwards = await db
      .select({ stream: tables.jobs.stream, position: tables.jobs.streamPosition })
      .from(tables.jobs)
      .where(and(eq(tables.jobs.kind, 'forward'), like(tables.jobs.stream, 'remote-order/%')))
      .orderBy(asc(tables.jobs.stream), asc(tables.jobs.streamPosition));
    expect(forwards).toEqual([
      { stream: 'remote-order/ord_f1', position: 0 },
      { stream: 'remote-order/ord_f1', position: 1 },
      { stream: 'remote-order/ord_f2', position: 0 },
    ]);
  });
});
