/**
 * One-time Checkout and refunds against Stripe test mode
 *
 * The recorder tests (`stripe-provider.checkout.test.ts`) pin what we send. This suite proves Stripe
 * takes it: a book order with inline prices, shipping and tax opens a real Checkout page, reads back,
 * and a real test payment refunds by its PaymentIntent, with the `charge.refunded` event Stripe made
 * read by our parser after a real signature check. Run with `bun run test:live`; it fails (never skips)
 * without the key below. Each run makes new test-mode objects; nothing touches live money.
 *
 *   STRIPE_TEST_SECRET_KEY   sk_test_... (1Password vault "AI Agents", item "Stripe Storyjamas")
 *
 *   STRIPE_TEST_SECRET_KEY=$(op read 'op://AI Agents/Stripe Storyjamas/credential') bun run test:live
 */
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { isFailure, orThrow } from '@arki/failure';
import { money } from '@arki/money';

import { parseStripeCharge } from '../services/webhook-event-payloads.js';
import { stripeProviderOf } from './stripe-test-support.js';

const liveEnv = z
  .object({
    STRIPE_TEST_SECRET_KEY: z
      .string({
        error:
          'STRIPE_TEST_SECRET_KEY is not set: put the Stripe test-mode secret key from 1Password vault "AI Agents", item "Stripe Storyjamas", in it',
      })
      .startsWith('sk_test_', 'STRIPE_TEST_SECRET_KEY must be a test-mode key (sk_test_...): this suite makes and refunds payments'),
  })
  .parse(process.env);

const WEBHOOK_SECRET = 'whsec_live_suite';
const stripe = stripeProviderOf({
  apiKey: liveEnv.STRIPE_TEST_SECRET_KEY,
  webhookSecret: WEBHOOK_SECRET,
  environment: 'sandbox',
});
/** The bare SDK, for what a buyer does on the Checkout page: here, paying with Stripe's test card. */
const sdk = new Stripe(liveEnv.STRIPE_TEST_SECRET_KEY);
const run = randomUUID();

function bookOrder(withTax: boolean) {
  return {
    lineItems: [
      {
        name: 'Live suite book (hardcover)',
        amount: money('49.00', 'EUR'),
        description: 'Square, 24 pages',
        taxCode: 'txcd_35010000',
      },
    ],
    successUrl: 'https://example.com/orders/paid',
    cancelUrl: 'https://example.com/studio',
    shipping: {
      allowedCountries: ['RO', 'DE', 'FR'],
      options: [
        { name: 'Standard', amount: money('0.00', 'EUR'), deliveryDays: { minimum: 5, maximum: 9 } },
        { name: 'Express', amount: money('12.50', 'EUR'), deliveryDays: { minimum: 2, maximum: 3 } },
      ],
    },
    ...(withTax ? { automaticTax: { taxBehavior: 'inclusive' as const } } : {}),
    collectPhone: true,
    customerEmail: 'parent@example.com',
    clientReferenceId: `ord_${run}`,
    metadata: { orderId: `ord_${run}`, suite: 'arki-payments-live' },
    locale: 'ro' as const,
    idempotencyKey: `checkout-${withTax ? 'tax' : 'plain'}-${run}`,
  };
}

describe('one-time Checkout in Stripe test mode', () => {
  it('opens a Checkout page for a book with shipping and reads the open session back', async () => {
    const created = orThrow(await stripe.createPaymentCheckoutSession(bookOrder(false)));
    expect(created.sessionId).toMatch(/^cs_test_/);
    expect(created.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);

    const session = orThrow(await stripe.getCheckoutSession(created.sessionId));
    expect(session).toMatchObject({
      sessionId: created.sessionId,
      mode: 'payment',
      status: 'open',
      paymentStatus: 'unpaid',
      clientReferenceId: `ord_${run}`,
      metadata: { orderId: `ord_${run}`, suite: 'arki-payments-live' },
      buyer: { email: 'parent@example.com' },
      shipping: null,
    });
    expect(session?.amountSubtotal?.toJSON()).toEqual(money('49.00', 'EUR').toJSON());
  });

  it('opens a Checkout page with Stripe Tax on, prices including VAT (needs Stripe Tax set up on the account)', async () => {
    const created = orThrow(await stripe.createPaymentCheckoutSession(bookOrder(true)));
    expect(created.sessionId).toMatch(/^cs_test_/);
  });

  it('answers IdempotencyConflict for the same key with other parameters', async () => {
    const order = bookOrder(false);
    orThrow(await stripe.createPaymentCheckoutSession({ ...order, idempotencyKey: `conflict-${run}` }));
    const again = await stripe.createPaymentCheckoutSession({
      ...order,
      lineItems: [{ name: 'Another book', amount: money('34.00', 'EUR') }],
      idempotencyKey: `conflict-${run}`,
    });
    expect(isFailure(again) && again.code).toBe('payments.idempotency_conflict');
  });

  it('answers null for a session id Stripe never made', async () => {
    expect(await stripe.getCheckoutSession(`cs_test_missing${run.replaceAll('-', '')}`)).toBeNull();
  });
});

describe('refunds by PaymentIntent in Stripe test mode', () => {
  it('refunds part, then the rest, and the charge.refunded event Stripe made reads back after a signature check', async () => {
    // What the Checkout page does when the buyer pays: a confirmed PaymentIntent on Stripe's test card
    const intent = await sdk.paymentIntents.create({
      amount: 4900,
      currency: 'eur',
      payment_method: 'pm_card_visa',
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      metadata: { orderId: `ord_${run}` },
    });
    expect(intent.status).toBe('succeeded');

    const part = orThrow(
      await stripe.refundPaymentIntent(intent.id, {
        idempotencyKey: `refund-part-${run}`,
        amount: money('10.00', 'EUR'),
        reason: 'service_not_delivered',
        metadata: { orderId: `ord_${run}` },
      }),
    );
    expect(part).toMatchObject({ providerRefundId: expect.stringMatching(/^re_/), status: 'succeeded' });
    const rest = orThrow(await stripe.refundPaymentIntent(intent.id, { idempotencyKey: `refund-rest-${run}` }));
    expect(rest.status).toBe('succeeded');

    // The event Stripe sent for the last refund, signed as Stripe signs a webhook delivery
    const chargeId = typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id;
    const events = await sdk.events.list({ type: 'charge.refunded', limit: 20 });
    const event = events.data.find(
      found => found.data.object.object === 'charge' && found.data.object.id === chargeId && found.data.object.refunded,
    );
    expect(event, 'Stripe made a charge.refunded event for the full refund').toBeDefined();
    const payload = JSON.stringify(event);
    const signature = sdk.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const verified = orThrow(await stripe.constructWebhookEvent(payload, signature));
    const validated = await stripe.validateWebhook(payload, signature, '0', '203.0.113.7');
    expect(validated).toMatchObject({ isValid: true, eventType: 'payment.refunded' });

    expect(parseStripeCharge({ ...verified })).toMatchObject({
      providerPaymentId: intent.id,
      amountRefunded: 4900,
      currency: 'eur',
    });
  });
});
