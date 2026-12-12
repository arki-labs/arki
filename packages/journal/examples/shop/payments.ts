import { z } from 'zod';

/** A payment, and how much of it to give back. */
export const RefundRequest = z.object({ paymentId: z.string(), amount: z.int().positive() });
type RefundRequest = z.output<typeof RefundRequest>;

const Hold = z.object({ holdId: z.string() });
const Refund = z.object({ refundId: z.string() });

/** Calls the payment provider's HTTP API and checks each answer with its schema. */
async function call<Answer>(path: string, body: object, answer: z.ZodType<Answer>, idempotencyKey?: string) {
  const response = await fetch(`https://payments.example.com/v1/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`payment provider answered ${response.status} to ${path}`);
  return answer.parse(await response.json());
}

/** The payment provider. A call repeated with the same `idempotencyKey` is done once. */
export const payments = {
  hold: (request: RefundRequest) => call('holds', request, Hold),
  release: async (holdId: string) => {
    await call(`holds/${holdId}/release`, {}, z.unknown());
  },
  refund: (request: RefundRequest, idempotencyKey: string) => call('refunds', request, Refund, idempotencyKey),
};

export type Payments = typeof payments;
