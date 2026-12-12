import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';

import { journalTables } from '@arki/journal/pg';

/** The journal's own tables: `journal_events` (every event), `journal_jobs` (work for after the commit), and more. */
export const journalStore = journalTables();

/** A plain Postgres table. The journal writes it; you read it with ordinary selects. */
export const ordersTable = pgTable('orders', {
  id: varchar('id', { length: 64 }).primaryKey(),
  customerId: varchar('customer_id', { length: 64 }).notNull(),
  total: integer('total').notNull(),
  status: varchar('status', { enum: ['placed', 'paid'] }).notNull(),
  version: integer('version').notNull().default(0),
});
