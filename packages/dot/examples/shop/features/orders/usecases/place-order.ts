import type { Deps } from '../feature';
import type { Item, Order } from '../model/order';

/** Place an order: price the items, save the order. */
export const placeOrder = (deps: Pick<Deps, 'orders' | 'prices'>) => async (email: string, items: readonly Item[]) => {
  const totalCents = deps.prices.totalCents(items);
  const order: Order = { id: crypto.randomUUID(), email, items, totalCents, status: 'placed' };
  await deps.orders.save(order);
  return order;
};
