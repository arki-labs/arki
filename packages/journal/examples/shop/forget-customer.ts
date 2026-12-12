import { eq } from 'drizzle-orm';

import { orThrow } from '@arki/failure';

import { journal } from './journal';
import { database } from './database';
import { order } from './order';
import { ordersTable } from './tables';

/** A customer asked to be forgotten: erase them from the history of each of their orders. */
export async function forgetCustomer(customerId: string) {
  const theirOrders = await database.select().from(ordersTable)
    .where(eq(ordersTable.customerId, customerId));
  for (const { id } of theirOrders) {
    orThrow(await journal.forget(database, order, id));
  }
}
