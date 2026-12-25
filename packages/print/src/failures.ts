/**
 * The expected ways a print call does not succeed, each defined once. Every client method returns
 * them in place of its value and never throws them. Misuse (a product from another partner, files
 * in the wrong layout, `draft` on a production Lulu client) throws `FailureError` instead.
 */
import { z } from 'zod';

import { defineFailure } from '@arki/failure';

import { printPartners } from './types.js';

const partner = z.enum(printPartners);

/**
 * The partner refused the request, so it surely did not act on it. `retryable` is true for HTTP 429
 * and 5xx, when trying later can help; `upstreamStatus` is the partner's HTTP status.
 *
 * @fix Retry later when `data.retryable` is true. Otherwise fix the request (address, files, product) or the account.
 * @verify bun run test -- src/gelato.test.ts src/lulu.test.ts
 */
export const PrintRejected = defineFailure('print.rejected', {
  status: 422,
  data: z.object({
    partner,
    operation: z.string(),
    retryable: z.boolean(),
    upstreamStatus: z.number(),
    /** What the partner said, as text. */
    detail: z.string().optional(),
  }),
  message: ({ partner: name, operation, upstreamStatus, detail }) =>
    `${name} refused ${operation} (HTTP ${upstreamStatus})${detail === undefined ? '' : `: ${detail}`}`,
  remediation: 'Retry later when retryable is true; otherwise fix the request or the partner account.',
});

/**
 * The request failed in transit, timed out or was aborted. The partner may have acted on it: after a
 * `createOrder` or `cancelOrder` it is unknown whether the order exists or was cancelled.
 *
 * @fix Look the order up by its reference before trying again; never send a second `createOrder` blind.
 * @verify bun run test -- src/gelato.test.ts src/lulu.test.ts
 */
export const PrintUncertain = defineFailure('print.uncertain', {
  status: 503,
  data: z.object({
    partner,
    operation: z.string(),
    reason: z.enum(['timeout', 'aborted', 'network']),
  }),
  message: '{partner} {operation} did not finish ({reason}); the partner may have acted on it',
  remediation: 'Check the order at the partner before retrying.',
});

/**
 * The partner answered with something this package cannot read: a body that does not match its
 * documented shape, or an order status this package does not know. Nothing was assumed.
 *
 * @fix Read `data.detail`, then update the partner client's answer schema or status table.
 * @verify bun run test -- src/webhooks.test.ts
 */
export const PrintUnexpectedAnswer = defineFailure('print.unexpected_answer', {
  status: 502,
  data: z.object({ partner, operation: z.string(), detail: z.string() }),
  message: '{partner} answered {operation} in a shape this package does not know: {detail}',
  remediation: "Update the partner client to the partner's current answer.",
});

/**
 * The partner has no order with this id (HTTP 404).
 *
 * @fix Check the id: it is the partner's order id (`PrintOrder.id`), not your reference.
 * @verify bun run test -- src/gelato.test.ts src/lulu.test.ts
 */
export const PrintOrderNotFound = defineFailure('print.order_not_found', {
  status: 404,
  data: z.object({ partner, id: z.string() }),
  message: '{partner} has no order {id}',
  remediation: "Pass the partner's order id from PrintOrder.id.",
});

/**
 * The product does not accept this many inside pages. Pad the book to a count that passes
 * `pageRules` (at least `min`, a multiple of `multiple`, at most `max`).
 *
 * @fix Pad or trim the book to a page count that passes `pageRules(product)`.
 * @verify bun run test -- src/rules.test.ts
 */
export const PrintPageCountUnsupported = defineFailure('print.page_count_unsupported', {
  status: 422,
  data: z.object({
    partner,
    productId: z.string(),
    pageCount: z.number(),
    min: z.number(),
    max: z.number(),
    multiple: z.number(),
  }),
  message: '{partner} product {productId} does not take {pageCount} pages (min {min}, max {max}, multiple of {multiple})',
  remediation: 'Pad the book to a page count that passes pageRules.',
});

/**
 * A webhook did not carry the partner's signature or secret. Treat the body as untrusted and answer
 * HTTP 401.
 *
 * @fix Check the webhook secret configured at the partner matches the one given to the client.
 * @verify bun run test -- src/webhooks.test.ts
 */
export const PrintWebhookUnverified = defineFailure('print.webhook_unverified', {
  status: 401,
  data: z.object({ partner, reason: z.enum(['missing', 'mismatch']) }),
  message: '{partner} webhook signature {reason}',
  remediation: 'Configure the same webhook secret at the partner and in the client.',
});
