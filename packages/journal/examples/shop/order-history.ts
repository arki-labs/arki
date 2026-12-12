import { eq } from 'drizzle-orm';

import { database } from './database';
import { journalStore } from './tables';

/** Every event of one order, oldest first: the answer to "why does this order say paid?". */
export function orderHistory(orderId: string) {
  const events = journalStore.events;
  return database.select().from(events)
    .where(eq(events.entityId, orderId))
    .orderBy(events.version);
}
