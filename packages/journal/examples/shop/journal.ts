import { customerStats } from './customer-stats';
import { mailer } from './mailer';
import { fillPaidOrders } from './paid-orders';
import { payments } from './payments';
import { refundPayment } from './refund';
import { sendReceipt } from './send-receipt';
import { shop } from './shop';

/** The running journal: the one place that lists what runs after a write, and the services it may use. */
export const journal = shop.compose({
  projections: [customerStats, fillPaidOrders],
  effects: [sendReceipt],
  workflows: [refundPayment],
  // Who the workflow's own writes are recorded as.
  workflowMeta: { actorId: 'refund-workflow' },
  services: { mailer, payments },
});
