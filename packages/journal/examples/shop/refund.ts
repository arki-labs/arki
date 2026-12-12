import { z } from 'zod';

import { need } from '@arki/journal';

import type { Payments } from './payments';
import { RefundRequest } from './payments';
import { shop } from './shop';

/** What the provider's "refund settled" webhook says: when the money reached the customer. */
const RefundSettled = z.object({ settledAt: z.iso.datetime() });

/** What the refund takes, what it gives back, and the payment provider its steps call. */
const refundOptions = {
  version: 1,
  input: RefundRequest,
  output: z.object({ refundId: z.string(), settledAt: z.string() }),
  needs: { payments: need<Payments>() },
};

/** Give a customer their money back. A restart picks up where the refund stopped. */
export const refundPayment = shop
  .workflow('refund', refundOptions)
  .step('hold', ({ input, payments }) => payments.hold(input), {
    undo: ({ result, payments }) => payments.release(result.holdId),
  })
  .step('payBack', ({ input, key, payments }) => payments.refund(input, key), {
    output: z.object({ refundId: z.string() }),
  })
  .waitFor('settled', { signal: 'provider.refund.settled', schema: RefundSettled, timeout: '3d' })
  .finish(({ results }) => ({
    refundId: results.payBack.refundId,
    settledAt: results.settled.settledAt,
  }));
