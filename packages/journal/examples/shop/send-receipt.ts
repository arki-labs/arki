import { need } from '@arki/journal';

import type { Mailer } from './mailer';
import { shop } from './shop';
import { order } from './order';

/** After an order is paid and the write has committed: email the receipt. */
export const sendReceipt = shop.effect('send-receipt', order, { mailer: need<Mailer>() }, {
  OrderPaid: (event, { jobId, mailer }) =>
    mailer.send({ template: 'receipt', orderId: event.entityId, idempotencyKey: jobId }),
});
