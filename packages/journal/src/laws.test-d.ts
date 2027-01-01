/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Held elsewhere by type tests:
 * - a command writes only the events in its `writes`, and the error says which to add: `command-writes.test-d.ts`;
 * - a mutating verb and `run` need `meta` with an actor: `journal.test-d.ts`, `write-many.test-d.ts`;
 * - an effect has no `run`: `journal.test-d.ts`;
 * - a workflow's missing service fails `compose`: `compose-workflows.test-d.ts`.
 *
 * Not held by types (TypeScript cannot force a value to be used, nor see a write that skips the journal):
 * - law 1, write an entity row only through the journal;
 * - law 4, await every write, no `Promise.all` over writes;
 * - law 6, an effect is safe to repeat;
 * - `meta` below its top level: it is read-only one level deep (a deep type there breaks how effect types relate);
 * - `rerun` of a projection that reads a transient entity: the runtime throws `NO_HISTORY`.
 */
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import { orThrow } from '@arki/failure';

import type { JournalErrorCode, RootDb } from './index.js';
import { isJournalError, need } from './index.js';
import { initJournal } from './journal.js';
import { orders, tables } from './test-support.js';

// Compile-time only: tsc checks this file, vitest does not run it.
type AppDb = PgliteDatabase;
type AppTx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
declare const appDb: AppDb;
declare const appTx: AppTx;

const j = initJournal({ tables, meta: z.object({ actorId: z.string().min(1) }), db: appDb });
const Placed = j.event('Placed', z.object({ total: z.int().positive() }));
const Paid = j.event('Paid', z.object({ amount: z.int().positive() }));
const Tagged = j.event('Tagged', z.object({ tags: z.array(z.string()), at: z.object({ zone: z.string() }) }));
const order = j
  .entity('order', orders)
  .create(Placed, e => ({ customerId: 'cus_1', total: e.data.total, status: 'placed' }))
  .on(Paid, () => ({ status: 'paid' }))
  .on(Tagged, () => ({ note: 'tagged' }));
const draft = j
  .entity('draft', orders, { events: 'transient' })
  .create(Placed, e => ({ customerId: 'cus_1', total: e.data.total, status: 'placed' }));
const journal = j.compose({});

describe('the laws the compiler holds', () => {
  it('law 3: an error code is one of the journal codes, so a typo does not compile', () => {
    isJournalError(new Error('x'), 'CONFLICT');
    // @ts-expect-error -- 'CONFLICTT' is not a journal error code
    isJournalError(new Error('x'), 'CONFLICTT');

    // The code narrows the error: inside the branch, `code` is that one code.
    const error: unknown = new Error('x');
    if (isJournalError(error, 'CONFLICT')) {
      expectTypeOf(error.code).toEqualTypeOf<'CONFLICT'>();
    }
    if (isJournalError(error)) expectTypeOf(error.code).toEqualTypeOf<JournalErrorCode>();
  });

  it('law 5: drain and worker take the root database, never a transaction', async () => {
    // The compile error a transaction gets names the law.
    expectTypeOf<NonNullable<RootDb['rollback']>>().toExtend<`journal law 5: ${string}`>();
    orThrow(await journal.drain(appDb));
    // @ts-expect-error -- a transaction has `rollback()`, so it is not a root database
    orThrow(await journal.drain(appTx));
    journal.worker(appDb);
    // @ts-expect-error -- a transaction has `rollback()`, so it is not a root database
    journal.worker(appTx);
  });

  it('law 7: a reducer returns what the database stores', () => {
    j.entity('fits', orders).create(Placed, e => ({ customerId: 'c', total: e.data.total, status: 'placed' }));
    // @ts-expect-error -- 'shipped' is not a value of the `status` column
    j.entity('misfit', orders).create(Placed, e => ({ customerId: 'c', total: e.data.total, status: 'shipped' }));
  });

  it('law 8: an event is read-only all the way down, and an id is passed as it is stored', async () => {
    j.effect('read', order, {
      Paid: e => {
        const copy = { ...e.data, amount: e.data.amount + 1 };
        // @ts-expect-error -- `data` is read-only: copy before you change
        e.data = copy;
        // @ts-expect-error -- `type` is read-only
        e.type = 'Placed';
        // @ts-expect-error -- `meta` is read-only
        e.meta.actorId = 'usr_other';
        return Promise.resolve();
      },
      Tagged: e => {
        const sorted = [...e.data.tags].sort();
        // @ts-expect-error -- an array inside `data` is read-only: `[...tags].sort()`, not `tags.sort()`
        e.data.tags.sort();
        // @ts-expect-error -- an object inside `data` is read-only
        e.data.at.zone = 'UTC';
        return Promise.resolve(sorted);
      },
    });
    // A reducer may return event data as it is: the journal writes it and never changes it.
    j.entity('keeps', orders).create(Placed, e => ({ customerId: 'c', total: e.data.total, status: 'placed' }));
    orThrow(await journal.verify(appDb, order, 'ord_1'));
    // @ts-expect-error -- an order id is `ord_${string}`, the type of the stored column
    orThrow(await journal.verify(appDb, order, '1'));
  });

  it('a transient entity keeps no events, so the history verbs do not take it', async () => {
    orThrow(await journal.verify(appDb, order, 'ord_1'));
    // @ts-expect-error -- a transient entity keeps no events
    orThrow(await journal.verify(appDb, draft, 'ord_1'));
    // @ts-expect-error -- a transient entity keeps no events
    orThrow(await journal.replay(appDb, draft, 'ord_1'));
    // @ts-expect-error -- a transient entity keeps no events
    orThrow(await journal.repair(appDb, draft, 'ord_1'));
    // @ts-expect-error -- a transient entity keeps no events
    orThrow(await journal.forget(appDb, draft, 'ord_1'));
    // @ts-expect-error -- a transient entity keeps no events
    await journal.copyLog(appDb, draft, { to: 'stored' });
    await appDb.transaction(async tx => {
      // @ts-expect-error -- a transient entity keeps no events
      orThrow(await journal.adopt(tx, draft, 'ord_1', { meta: { actorId: 'usr_1' }, events: () => [Placed({ total: 1 })] }));
    });
  });

  it('an effect that needs a service does not compose without it', () => {
    const mail = j.effect('mail', order, { mailer: need<{ send(): Promise<void> }>() }, {
      Paid: (_e, { mailer }) => mailer.send(),
    });
    j.compose({ effects: [mail], services: { mailer: { send: () => Promise.resolve() } } });
    // @ts-expect-error -- `mail` needs `mailer`
    j.compose({ effects: [mail], services: {} });
  });

  it('startOn.timing is required', () => {
    const input = z.object({ orderId: z.string() });
    j.task(
      'close',
      {
        version: 1,
        input,
        startOn: { entity: order, event: Paid, timing: 'after-commit', id: e => e.entityId, input: e => ({ orderId: e.entityId }) },
      },
      () => Promise.resolve(),
    );
    j.task(
      'close-untimed',
      {
        version: 1,
        input,
        // @ts-expect-error -- `timing` is missing: say 'after-commit' or 'with-event'
        startOn: { entity: order, event: Paid, id: e => e.entityId, input: e => ({ orderId: e.entityId }) },
      },
      () => Promise.resolve(),
    );
  });
});
