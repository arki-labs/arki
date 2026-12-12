import { sql } from 'drizzle-orm';
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';

import { order } from './order';
import { shop } from './shop';

/** A read table: how many orders each customer has placed. */
export const customerOrderCounts = pgTable('customer_order_counts', {
  customerId: varchar('customer_id', { length: 64 }).primaryKey(),
  placed: integer('placed').notNull(),
});

/** Counts each new order inside the write's own transaction, so the count is always exact. */
export const customerStats = shop.projection('customer-stats', order, {
  OrderPlaced: (tx, event) =>
    tx
      .insert(customerOrderCounts)
      .values({ customerId: event.data.customerId, placed: 1 })
      .onConflictDoUpdate({
        target: customerOrderCounts.customerId,
        set: { placed: sql`${customerOrderCounts.placed} + 1` },
      }),
});
