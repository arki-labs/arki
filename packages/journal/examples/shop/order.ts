import { z } from 'zod';

import { shop } from './shop';
import { ordersTable } from './tables';

// The events: what can happen to an order, each with its data.
export const OrderPlaced = shop.event(
  'OrderPlaced',
  z.object({ customerId: z.string(), total: z.int().positive() }),
  { erased: data => ({ ...data, customerId: '' }) },
);
export const OrderPaid = shop.event('OrderPaid', z.object({ amount: z.int().positive() }));
export const OrderCancelled = shop.event('OrderCancelled', z.object({ reason: z.string().min(1) }));

// The order: one row of `ordersTable`, and what each event does to it.
export const order = shop
  .entity('order', ordersTable)
  .create(OrderPlaced, event => ({ ...event.data, status: 'placed' }))
  .on(OrderPaid, () => ({ status: 'paid' })) // only the columns that change
  .on(OrderCancelled, () => null); // deletes the row; its events stay
