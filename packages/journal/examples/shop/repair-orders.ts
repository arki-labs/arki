import { orThrow } from '@arki/failure';

import { journal } from './journal';
import { database } from './database';
import { order } from './order';
import { ordersTable } from './tables';

/** After a reducer fix: check every order against its events; rebuild the ones that differ. */
export async function repairOrders() {
  const all = await database.select({ id: ordersTable.id }).from(ordersTable);
  for (const { id } of all) {
    const check = orThrow(await journal.verify(database, order, id));
    if (!check.ok) orThrow(await journal.repair(database, order, id));
  }
}
