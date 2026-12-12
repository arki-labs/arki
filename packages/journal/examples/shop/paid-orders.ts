import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';

import { shop } from './shop';
import { order } from './order';

/** A read table for the accounting team: one line per paid order. */
export const paidOrders = pgTable('paid_orders', {
  orderId: varchar('order_id', { length: 64 }).primaryKey(),
  amount: integer('amount').notNull(),
});

/** Fills `paidOrders` after the commit. Added months later, it starts at the oldest event. */
export const fillPaidOrders = shop.projection(
  'paid-orders',
  order,
  {
    OrderPaid: (tx, event) =>
      tx.insert(paidOrders).values({ orderId: event.entityId, amount: event.data.amount }),
  },
  { lane: 'async' },
);
