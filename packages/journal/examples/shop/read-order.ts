import { eq } from 'drizzle-orm';

import { database } from './database';
import { ordersTable } from './tables';

/** Reading an order is a plain select. No events are replayed. */
export async function readOrder(orderId: string) {
  const [row] = await database.select().from(ordersTable).where(eq(ordersTable.id, orderId));
  return row;
}
