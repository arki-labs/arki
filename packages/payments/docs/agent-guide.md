# @arki/payments for agents

The long form of [llms.txt](../llms.txt). When they disagree, `src/index.ts` wins.

## The model

1. A **provider** (`BasePaymentProvider`, with `StripeProvider`) talks to the payment service. It takes keys and an `environment`.
2. **Tables and repositories** come from factories. The app passes its `pgSchema` and its user id column.
3. **Services** hold the rules: `RefundService`, `SubscriptionManager`, `DunningService`. They return failures for expected refusals.
4. **Journal commands** write through `@arki/journal` and return its failures when a rule says no. Schema failures (`InvalidInput`, `AsyncSchema`, `ValidatorDefect` from `@arki/failure`) also return without writing. Managed transactions return canonical transaction failures from `@arki/db/errors`; services preserve them unless a specific refund rule applies.
5. **Routers** are not here. The app builds them from the services.
6. An expected answer is a returned `payments.*` failure. A bug, bad input or provider fault throws outside the managed journal transaction boundary.

## Task map

### Charge or check a card

1. Build `StripeProvider` once at boot.
2. Call the provider method. Pass an `idempotencyKey`.
3. Check the result with `isFailure`.

```ts
import { isFailure } from '@arki/failure';
import { CardDeclined } from '@arki/payments/core/providers/provider-error';

const result = CardDeclined({ providerCode: 'card_declined' });
export const ask = isFailure(result) && CardDeclined.is(result) ? 'ask for another card' : 'continue';
```

### Request and decide a refund

1. Build `RefundService` with a `systemUserId`.
2. Call `requestRefund`. Branch on the returned failure.
3. Call `approveRefund` or `rejectRefund` for a pending refund.

A refund under the auto-approve limit is approved at once.

Only `TransactionRejected` with SQLSTATE `23505` for the pending-refund index becomes `DuplicatePendingRefund`, retaining the transaction failure as its private cause. Other transaction failures pass through unchanged. A failed request command stops the service before any provider request. For `TransactionCommitUncertain`, reconcile the stored refund before retrying: the write may already be durable.

### Erase a person who has refunds

1. Run `forgetRefundUser` with the person's `userId`, through your app's command runner.
2. Run it again while the answer's `remaining` is above 0.
3. Then delete the user row. No refund points at it any more.

The refunds stay, with `requestedBy`, `approvedBy` or `rejectedBy` null where they named the person.

### Take a one-time payment with Stripe Checkout

For a physical order such as a printed book: no `payments` row and no saved Stripe Price.

1. Call `createPaymentCheckoutSession` with inline line items (`name`, `amount` as `Money`, `imageUrl`), `shipping` (`allowedCountries`, `options` with prices), `automaticTax` and the order id in `clientReferenceId` and `metadata`. Pass an `idempotencyKey`. Send the buyer to the returned `url`.
2. On `checkout.session.completed` (or `checkout.session.async_payment_succeeded`), read the session with `parseStripeCheckoutSession(event)` or `getCheckoutSession(sessionId)`. Act when `paymentStatus` is `paid`. Keep `paymentIntentId`.
3. With `WebhookHandler`, the event type is `checkout.completed`. It emits `checkout:completed` with `{ checkout, webhookId }` and writes no row. For an order you must not lose, use `registerEventHandler('checkout.completed', ...)`: a throw there makes the provider resend.
4. To give the money back, call `refundPaymentIntent(paymentIntentId, { idempotencyKey })`. `charge.refunded` events name the same PaymentIntent (`parseStripeCharge`).

```ts
import { money } from '@arki/money';

export const bookOrder = {
  lineItems: [{ name: 'Printed book (hardcover)', amount: money('49.00', 'EUR'), taxCode: 'txcd_35010000' }],
  successUrl: 'https://app.example/orders/ord_1',
  cancelUrl: 'https://app.example/studio',
  shipping: { allowedCountries: ['RO', 'DE'], options: [{ name: 'Standard', amount: money('0.00', 'EUR') }] },
  automaticTax: { taxBehavior: 'inclusive' as const },
  clientReferenceId: 'ord_1',
  metadata: { orderId: 'ord_1' },
  idempotencyKey: 'checkout-ord_1',
};
```

### Wire the package into an app

1. Call `createCoreTables` and the other table factories with the app's `pgSchema`.
2. Register the Drizzle relations in the app's `relations.ts`.
3. Build the RPC router from the services.
4. Inject the Stripe keys at boot.

## Rules that bite

- A refund after the window (90 days by default) returns `RefundWindowExceeded`.
- A refund in another currency returns `RefundCurrencyMismatch` (`payments.refund_currency_mismatch`). Nothing is written.
- `rate_limited` and `unavailable` provider faults can pass on retry. `authentication` cannot.
- The webhook handler throws a refused write on purpose. The provider's resend retries it. Stripe signature validation narrows canonical HTTP verification results; unavailable or defective crypto remains invalid and does not mark the event processed.
- A journal command's `detail` is the message. Show it to the user.
- A one-time Checkout payment has no `payments` row. The built-in `charge.refunded` handling answers `payments.webhook_target_not_found` for its PaymentIntent, so an app that tracks orders elsewhere handles `payment.refunded` itself (`registerEventHandler` or its own route with `parseStripeCharge`).
- Every amount of one Checkout Session is in one currency. A second currency throws an invariant failure before any request.

## Errors

ID generators return their successful ID or the canonical `IdGenerationFailure` from `@arki/contracts` (`ID_GENERATION_FAILURES`). ID schemas and aliases describe successful strings only. Journal commands, provider creates, checkout setup and webhook claiming return these failures before their writes or provider effects. Check `isFailure` before reading the success. The Stripe and RevenueCat subscription presets return the exact journal write failure, including ID failures, instead of acknowledging the delivery. Webhook routes must reject a returned failure so the provider can retry. Drizzle scalar defaults still throw at the callback boundary; direct repository inserts that rely on those defaults need an owned transaction to recover the failure.

| Code                                | Status | Meaning                                | What to do                            |
| ----------------------------------- | ------ | -------------------------------------- | ------------------------------------- |
| `payments.card_declined`            | 402    | The card was refused                   | Ask for another card                  |
| `payments.idempotency_conflict`     | 409    | The key was used with other parameters | Use a new key                         |
| `payments.reference_not_found`      | 404    | An id has no row or no provider id     | Check the id                          |
| `payments.transaction_not_found`    | 404    | The payment does not exist             | Check the id                          |
| `payments.refund_window_exceeded`   | 422    | The payment is past the refund window  | Refund outside this workflow          |
| `payments.duplicate_pending_refund` | 409    | A refund already waits                 | Decide the pending one first          |
| `payments.refund_amount_exceeded`   | 422    | More than can be refunded              | Ask for at most the refundable amount |
| `payments.refund_not_found`         | 404    | No refund has this id                  | Check the id                          |
| `payments.refund_invalid_state`     | 409    | The refund is no longer pending        | Read the refund again                 |

A thrown `PaymentProviderError` carries `code`, `providerCode` and `retryable`.

A broken internal check throws `ARKI_FAILURE_E008` (`invariant` from `@arki/failure`). It is a bug, never a case to handle. This package has no thrown codes of its own.

## Verify

```sh
bun run test
bun run test:docs
STRIPE_TEST_SECRET_KEY=sk_test_... bun run test:live
```

`test:live` runs one-time Checkout and refunds against Stripe test mode. It fails, never skips, without `STRIPE_TEST_SECRET_KEY`.
