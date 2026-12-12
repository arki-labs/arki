import { defineFeature, domainService } from '@arki/dot/feature';

import type { Item } from '../../model/order';
import { payments } from '../../../../infra/payments';
import { prices } from '../../domain-services/prices';
import { orderStore } from '../../infra/order-store';

/** Refunds, a child of the orders feature. It asks its parent for the shared `prices`. */
export const refunds = defineFeature('orders.refunds')
  .needs({
    orders: orderStore.provides.orders,
    payments: payments.provides.payments,
    prices: domainService(prices),
  })
  .usecases({
    refundItems:
      ({ orders, payments, prices }) =>
      async (orderId: string, items: readonly Item[]) => {
        const order = await orders.find(orderId);
        if (order?.status !== 'paid') return { ok: false, refused: 'not-paid' } as const;
        await payments.refund(order.email, prices.totalCents(items));
        return { ok: true } as const;
      },
  })
  .entrypoints();
