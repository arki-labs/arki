import { z } from 'zod';

import { CommandConflict, CommandNotFound } from '@arki/journal';

import { shop } from './shop';
import { order, OrderPaid } from './order';

/** Pay an order: check the rule, then record what happened. */
export const payOrder = shop.command(
  'payOrder',
  z.object({ orderId: z.string(), amount: z.int().positive() }),
  { writes: [OrderPaid] },
  (input, { write }) =>
    write(order, input.orderId, row => {
      if (!row) return CommandNotFound({ detail: 'Order not found' });
      if (row.status !== 'placed') {
        return CommandConflict({ detail: `Order is already ${row.status}` });
      }
      return [OrderPaid({ amount: input.amount })];
    }),
);
