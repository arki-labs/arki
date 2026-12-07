/**
 * `journal.writeMany` types: callers write no type arguments. Each item takes `write`'s `events`,
 * the row is the entity's row, ids are the entity's ids, and the result is each item's
 * `WriteResult` or the failures a write can return, inferred from the callbacks.
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { IdGenerationFailure } from '@arki/contracts';
import type { SchemaFailure } from '@arki/failure';
import { defineFailure } from '@arki/failure';

import type { WriteResult } from './api.js';
import type { OrderId } from './test-support.js';
import type { DbHandle, EventsOf, Row } from './types.js';
import type { orders } from './test-support.js';
import { j, meta, order, OrderPaid, OrderPlaced } from './test-support.js';

const journal = j.compose({});
const Unpaid = defineFailure('order.unpaid', { message: 'The order is not paid.' });
declare const tx: DbHandle;
declare const ids: readonly OrderId[];

describe('writeMany types', () => {
  it('infers the row, the result and the returned failure with no type arguments', () => {
    const written = journal.writeMany(tx, order, {
      meta,
      items: ids.map(id => ({
        id,
        expectedVersion: 1,
        events: row => {
          expectTypeOf(row).toEqualTypeOf<Row<typeof orders> | null>();
          return row === null ? Unpaid() : [OrderPaid({ amount: 1 })];
        },
      })),
    });
    expectTypeOf(written).resolves.toEqualTypeOf<
      | WriteResult<typeof orders, EventsOf<typeof order>, { actorId: string }, 'id'>[]
      | ReturnType<typeof Unpaid>
      | SchemaFailure
      | IdGenerationFailure
    >();
  });

  it('refuses an id of another entity and a meta that does not fit', () => {
    expectTypeOf(
      journal.writeMany(tx, order, {
        meta,
        // @ts-expect-error -- not an order id
        items: [{ id: 'acc_1', events: () => [OrderPlaced({ customerId: 'c', total: 1 })] }],
      }),
    ).not.toBeNever();
    expectTypeOf(
      journal.writeMany(tx, order, {
        // @ts-expect-error -- meta needs an actorId
        meta: {},
        items: [],
      }),
    ).not.toBeNever();
  });
});
