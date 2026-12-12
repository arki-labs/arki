import { infra } from '@arki/dot';

import type { Order } from '../model/order';
import { database } from '../../../infra/database';

/** Saves and finds orders. Only this file touches the database's orders table. */
export const orderStore = infra({
  name: 'order-store',
  needs: { db: database.provides.db },
  provides: {
    orders: ({ db }) => ({
      find: (id: string) => Promise.resolve(db.orders.get(id) ?? null),
      save: (order: Order) => {
        db.orders.set(order.id, order);
        return Promise.resolve();
      },
    }),
  },
});
