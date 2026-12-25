---
'@arki/payments': minor
---

One-time Stripe Checkout payments for physical orders. `StripeProvider.createPaymentCheckoutSession` takes inline line items (name, picture, `Money` amount, no saved Stripe Price), shipping address collection with allowed countries, shipping options with prices and delivery days, Stripe Tax (`inclusive` or `exclusive` prices), phone collection, metadata (also put on the PaymentIntent), a client reference and an idempotency key. `getCheckoutSession` reads a session back as a `PaymentCheckout`: status, payment status, total, tax and shipping as `Money`, buyer email, name and phone, the shipping address with the recipient's name, and the PaymentIntent id. `refundPaymentIntent` refunds by Stripe PaymentIntent id, for a payment with no `payments` row.

Webhooks: `checkout.session.completed` and `checkout.session.async_payment_succeeded` map to the new event type `checkout.completed`. `parseStripeCheckoutSession` reads the session from the event; `WebhookHandler` emits `checkout:completed` for a payment-mode session and writes no row. Breaking: the `webhook_event_type` enum gains `checkout.completed`, so apps that use `createCoreTables` need a migration (see `docs/upgrades/0.7.0-to-0.8.0.md`).

New `test:live` script runs the one-time Checkout and refund calls against Stripe test mode; it fails without `STRIPE_TEST_SECRET_KEY`.

Docs: agent guide task "Take a one-time payment with Stripe Checkout", README Limits, API reference, `llms.txt`.
no demo impact: no demo takes a one-time Checkout payment.
