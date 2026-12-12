import { z } from 'zod';

import { journal } from './journal';
import { database } from './database';
import { payOrder } from './pay-order';

/** The body of the payment provider's "payment succeeded" webhook. */
export const PaymentSucceeded = z.object({ eventId: z.string(), orderId: z.string(), amount: z.int().positive() });

/**
 * Runs after the route has checked the provider's signature. The provider sends the same webhook again until it gets
 * an answer, so its event id is the idempotency key: a repeat returns the first result and writes nothing.
 */
export function payFromWebhook(body: z.output<typeof PaymentSucceeded>) {
  const input = { orderId: body.orderId, amount: body.amount };
  const who = { actorId: 'payment-provider' };
  const key = `payment:${body.eventId}`;
  return journal.run(database, payOrder, input, who, { idempotencyKey: key });
}
