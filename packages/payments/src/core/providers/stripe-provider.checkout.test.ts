/**
 * StripeProvider: one-time Checkout payments for physical orders
 *
 * A printed book is paid once through Stripe Checkout: inline prices (no saved Stripe Price), a
 * shipping address in the countries the print partner ships to, shipping options with prices,
 * Stripe Tax for EU VAT, and metadata that ties the session back to the app's order. These tests
 * pin what goes over the wire and how a finished session reads back, with Stripe's HTTP layer
 * replaced by a recorder. `stripe-checkout.live.test.ts` runs the same calls against Stripe test mode.
 */
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { SchemaFailure, SuccessOf } from '@arki/failure';
import type { Money } from '@arki/money';
import { FAILURE_ERROR_CODES, isFailure, orThrow } from '@arki/failure';
import { money } from '@arki/money';

import type { PaymentCheckout, StripeProvider } from './stripe-provider.js';
import type { RecordedStripeRequest } from './stripe-test-support.js';
import { createFakeStripeHttp, paidCheckoutSession, stripeProviderOf } from './stripe-test-support.js';

function provider(respond: (request: RecordedStripeRequest) => { status?: number; body: unknown }) {
  const http = createFakeStripeHttp(respond);
  const stripe = stripeProviderOf(
    { apiKey: 'sk_test_fake', webhookSecret: 'whsec_fake', environment: 'sandbox' },
    { httpClient: http.client, maxNetworkRetries: 0 },
  );
  return { stripe, requests: http.requests };
}

const created = () => ({ body: { id: 'cs_book', object: 'checkout.session', url: 'https://checkout.stripe.test/cs_book' } });

/** A book order as the print studio sends it: one book, EU shipping, VAT included in the prices. */
function bookOrder() {
  return {
    lineItems: [
      {
        name: 'The Fox Who Lost Her Scarf (hardcover)',
        amount: money('49.00', 'EUR'),
        description: 'Square, 24 pages',
        imageUrl: 'https://img.example/cover.jpg',
        taxCode: 'txcd_35010000',
      },
    ],
    successUrl: 'https://app.example/orders/ord_1?paid=1',
    cancelUrl: 'https://app.example/studio/bk_1',
    shipping: {
      allowedCountries: ['RO', 'DE', 'FR'],
      options: [
        { name: 'Standard', amount: money('0.00', 'EUR'), deliveryDays: { minimum: 5, maximum: 9 } },
        { name: 'Express', amount: money('12.50', 'EUR'), deliveryDays: { minimum: 2, maximum: 3 } },
      ],
    },
    automaticTax: { taxBehavior: 'inclusive' as const },
    collectPhone: true,
    customerEmail: 'parent@example.com',
    clientReferenceId: 'ord_1',
    metadata: { orderId: 'ord_1', gift: 'yes' },
    locale: 'ro' as const,
    idempotencyKey: 'checkout-ord_1',
  };
}

describe('createPaymentCheckoutSession', () => {
  it('sends a payment-mode session with inline prices, shipping, tax and the order metadata', async () => {
    const { stripe, requests } = provider(created);

    const result = await stripe.createPaymentCheckoutSession(bookOrder());

    expect(result).toEqual({ url: 'https://checkout.stripe.test/cs_book', sessionId: 'cs_book' });
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.method).toBe('POST');
    expect(request?.path).toBe('/v1/checkout/sessions');
    expect(request?.headers['idempotency-key']).toBe('checkout-ord_1');
    expect(request?.form).toMatchObject({
      mode: 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'eur',
      'line_items[0][price_data][unit_amount]': '4900',
      'line_items[0][price_data][tax_behavior]': 'inclusive',
      'line_items[0][price_data][product_data][name]': 'The Fox Who Lost Her Scarf (hardcover)',
      'line_items[0][price_data][product_data][images][0]': 'https://img.example/cover.jpg',
      'line_items[0][price_data][product_data][tax_code]': 'txcd_35010000',
      'shipping_address_collection[allowed_countries][0]': 'RO',
      'shipping_address_collection[allowed_countries][2]': 'FR',
      'shipping_options[0][shipping_rate_data][type]': 'fixed_amount',
      'shipping_options[0][shipping_rate_data][display_name]': 'Standard',
      'shipping_options[0][shipping_rate_data][fixed_amount][amount]': '0',
      'shipping_options[1][shipping_rate_data][fixed_amount][amount]': '1250',
      'shipping_options[1][shipping_rate_data][fixed_amount][currency]': 'eur',
      'shipping_options[1][shipping_rate_data][tax_behavior]': 'inclusive',
      'shipping_options[1][shipping_rate_data][delivery_estimate][minimum][unit]': 'business_day',
      'shipping_options[1][shipping_rate_data][delivery_estimate][minimum][value]': '2',
      'shipping_options[1][shipping_rate_data][delivery_estimate][maximum][value]': '3',
      'phone_number_collection[enabled]': 'true',
      'automatic_tax[enabled]': 'true',
      customer_email: 'parent@example.com',
      client_reference_id: 'ord_1',
      success_url: 'https://app.example/orders/ord_1?paid=1',
      cancel_url: 'https://app.example/studio/bk_1',
      locale: 'ro',
      'metadata[orderId]': 'ord_1',
      // On the PaymentIntent too, so the charge and its refunds lead back to the order
      'payment_intent_data[metadata][orderId]': 'ord_1',
      'payment_intent_data[metadata][gift]': 'yes',
    });
    // A one-time payment is not a subscription: no promotion codes or trial are turned on by us
    expect(Object.keys(request?.form ?? {}).some(key => key.startsWith('subscription_data'))).toBe(false);
  });

  it('sends a zero-decimal currency in its own units and leaves shipping and tax off when not asked', async () => {
    const { stripe, requests } = provider(created);

    orThrow(
      await stripe.createPaymentCheckoutSession({
        lineItems: [{ name: 'Book', amount: money('4500', 'JPY'), quantity: 2 }],
        successUrl: 'https://a.example/s',
        cancelUrl: 'https://a.example/c',
      }),
    );

    const form = requests[0]?.form ?? {};
    expect(form).toMatchObject({ 'line_items[0][price_data][unit_amount]': '4500', 'line_items[0][quantity]': '2' });
    expect(Object.keys(form).filter(key => /shipping|automatic_tax|phone|tax_behavior|payment_intent_data/.test(key))).toEqual([]);
  });

  it('puts the Stripe customer on the session and leaves the email out', async () => {
    const { stripe, requests } = provider(created);
    orThrow(await stripe.createPaymentCheckoutSession({ ...bookOrder(), providerCustomerId: 'cus_parent' }));
    expect(requests[0]?.form['customer']).toBe('cus_parent');
    expect(requests[0]?.form['customer_email']).toBeUndefined();
  });

  it('refuses lists Stripe refuses before any request', async () => {
    const { stripe, requests } = provider(created);
    const order = bookOrder();

    const cases = [
      { ...order, lineItems: [] },
      { ...order, shipping: { ...order.shipping, allowedCountries: ['ro'] } },
      { ...order, shipping: { ...order.shipping, allowedCountries: [] } },
      { ...order, shipping: { ...order.shipping, options: [] } },
      { ...order, shipping: { ...order.shipping, options: [...order.shipping.options, ...order.shipping.options, ...order.shipping.options] } },
      { ...order, metadata: { ['k'.repeat(41)]: 'x' } },
      { ...order, metadata: { note: 'x'.repeat(501) } },
      { ...order, successUrl: 'https://a.example/\u{D800}' },
      { ...order, idempotencyKey: 'line\nbreak' },
    ];
    for (const params of cases) {
      expect(await stripe.createPaymentCheckoutSession(params)).toMatchObject({ code: 'schema.invalid_input' });
    }
    expect(requests).toHaveLength(0);
  });

  it('throws an invariant failure for an amount in a second currency, or a bad quantity, before any request', async () => {
    const { stripe, requests } = provider(created);
    const order = bookOrder();

    await expect(
      stripe.createPaymentCheckoutSession({
        ...order,
        shipping: { ...order.shipping, options: [{ name: 'Standard', amount: money('5.00', 'USD') }] },
      }),
    ).rejects.toMatchObject({ code: FAILURE_ERROR_CODES.invariant });
    await expect(
      stripe.createPaymentCheckoutSession({ ...order, lineItems: [{ name: 'Book', amount: money('1.00', 'EUR'), quantity: 0 }] }),
    ).rejects.toMatchObject({ code: FAILURE_ERROR_CODES.invariant });
    expect(requests).toHaveLength(0);
  });

  it('returns a negative amount as money.provider_amount before any request', async () => {
    const { stripe, requests } = provider(created);
    const result = await stripe.createPaymentCheckoutSession({
      ...bookOrder(),
      lineItems: [{ name: 'Book', amount: money('-1.00', 'EUR') }],
    });
    expect(result).toMatchObject({ code: 'money.provider_amount' });
    expect(requests).toHaveLength(0);
  });

  it('returns IdempotencyConflict when the key was used with other parameters', async () => {
    const { stripe } = provider(() => ({
      status: 400,
      body: { error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used once.' } },
    }));
    expect(await stripe.createPaymentCheckoutSession(bookOrder())).toMatchObject({
      code: 'payments.idempotency_conflict',
    });
  });
});

describe('getCheckoutSession', () => {
  it('reads what was paid, by whom, where it ships and the PaymentIntent that holds the money', async () => {
    const { stripe, requests } = provider(() => ({ body: paidCheckoutSession() }));

    const checkout = orThrow(await stripe.getCheckoutSession('cs_book'));

    expect(requests[0]).toMatchObject({ method: 'GET', path: '/v1/checkout/sessions/cs_book' });
    expect(checkout).toMatchObject({
      sessionId: 'cs_book',
      mode: 'payment',
      status: 'complete',
      paymentStatus: 'paid',
      paymentIntentId: 'pi_book',
      clientReferenceId: 'ord_1',
      metadata: { orderId: 'ord_1' },
      buyer: { email: 'parent@example.com', name: 'Ana Pop', phone: '+40700000000' },
      shipping: {
        name: 'Maria Ionescu',
        address: { line1: 'Str. Lunga 1', line2: null, city: 'Brasov', state: null, postalCode: '500001', country: 'RO' },
      },
    });
    expect(checkout?.amountTotal?.toJSON()).toEqual(money('61.50', 'EUR').toJSON());
    expect(checkout?.amountSubtotal?.toJSON()).toEqual(money('49.00', 'EUR').toJSON());
    expect(checkout?.amountTax?.toJSON()).toEqual(money('11.46', 'EUR').toJSON());
    expect(checkout?.amountShipping?.toJSON()).toEqual(money('12.50', 'EUR').toJSON());
  });

  it('reads an open session: no PaymentIntent, no address yet, the email from customer_email', async () => {
    const { stripe } = provider(() => ({
      body: paidCheckoutSession({
        status: 'open',
        payment_status: 'unpaid',
        payment_intent: null,
        customer_email: 'parent@example.com',
        customer_details: null,
        collected_information: null,
        total_details: null,
      }),
    }));

    expect(orThrow(await stripe.getCheckoutSession('cs_book'))).toMatchObject({
      status: 'open',
      paymentStatus: 'unpaid',
      paymentIntentId: null,
      shipping: null,
      amountTax: null,
      amountShipping: null,
      buyer: { email: 'parent@example.com', name: null, phone: null },
    });
  });

  it('answers null for a session Stripe does not have', async () => {
    const { stripe } = provider(() => ({
      status: 404,
      body: { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such checkout.session' } },
    }));
    expect(await stripe.getCheckoutSession('cs_missing')).toBeNull();
  });

  it('returns the money failure of an amount Stripe sent that is not a valid Money', async () => {
    const { stripe } = provider(() => ({ body: paidCheckoutSession({ currency: 'zzz' }) }));
    const result = await stripe.getCheckoutSession('cs_book');
    expect(isFailure(result) && result.code).toBe('money.unknown_currency');
  });

  it('returns InvalidInput for a session body the schema refuses, and for an id Stripe cannot take', async () => {
    const { stripe, requests } = provider(() => ({ body: paidCheckoutSession({ payment_status: 42 }) }));
    expect(await stripe.getCheckoutSession('cs_book')).toMatchObject({ code: 'schema.invalid_input' });
    expect(await stripe.getCheckoutSession('cs_\u{DC00}')).toMatchObject({ code: 'schema.invalid_input' });
    expect(requests).toHaveLength(1);
  });
});

/** Stripe's answer to a refund request, for the amount asked. */
function refunded(request: RecordedStripeRequest) {
  return {
    body: {
      id: 're_book',
      object: 'refund',
      amount: Number(request.form['amount'] ?? 6150),
      currency: 'eur',
      status: 'succeeded',
      metadata: {},
    },
  };
}

describe('refundPaymentIntent', () => {
  it('refunds the PaymentIntent with the key, amount, reason and metadata', async () => {
    const { stripe, requests } = provider(refunded);

    const result = await stripe.refundPaymentIntent('pi_book', {
      idempotencyKey: 'refund-ord_1',
      amount: money('49.00', 'EUR'),
      reason: 'service_not_delivered',
      metadata: { orderId: 'ord_1' },
    });

    expect(result).toEqual({ providerRefundId: 're_book', status: 'succeeded', failureReason: null });
    expect(requests[0]).toMatchObject({
      method: 'POST',
      path: '/v1/refunds',
      form: {
        payment_intent: 'pi_book',
        amount: '4900',
        reason: 'requested_by_customer',
        'metadata[orderId]': 'ord_1',
      },
    });
    expect(requests[0]?.headers['idempotency-key']).toBe('refund-ord_1');
  });

  it('refunds the whole rest of the payment when no amount is given', async () => {
    const { stripe, requests } = provider(refunded);
    orThrow(await stripe.refundPaymentIntent('pi_book', { idempotencyKey: 'refund-all' }));
    expect(requests[0]?.form['amount']).toBeUndefined();
  });

  it('refuses a key a header cannot carry or metadata a row cannot hold, before any request', async () => {
    const { stripe, requests } = provider(refunded);
    expect(await stripe.refundPaymentIntent('pi_book', { idempotencyKey: '' })).toMatchObject({
      code: 'schema.invalid_input',
    });
    expect(
      await stripe.refundPaymentIntent('pi_book', { idempotencyKey: 'k', metadata: { note: 'a\u{0}b' } }),
    ).toMatchObject({ code: 'schema.invalid_input' });
    expect(requests).toHaveLength(0);
  });

  it('returns IdempotencyConflict when the key was used for another refund', async () => {
    const { stripe } = provider(() => ({
      status: 400,
      body: { error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used once.' } },
    }));
    expect(await stripe.refundPaymentIntent('pi_book', { idempotencyKey: 'refund-ord_1' })).toMatchObject({
      code: 'payments.idempotency_conflict',
    });
  });
});

describe('types', () => {
  it('getCheckoutSession answers PaymentCheckout or null, with the statuses as unions and amounts as Money', () => {
    expectTypeOf<SuccessOf<StripeProvider['getCheckoutSession']>>().toEqualTypeOf<PaymentCheckout | null>();
    expectTypeOf<PaymentCheckout['paymentStatus']>().toEqualTypeOf<'paid' | 'unpaid' | 'no_payment_required'>();
    expectTypeOf<PaymentCheckout['mode']>().toEqualTypeOf<'payment' | 'subscription' | 'setup'>();
    expectTypeOf<PaymentCheckout['amountTotal']>().toEqualTypeOf<Money | null>();
    expectTypeOf<PaymentCheckout['paymentIntentId']>().toEqualTypeOf<string | null>();
  });

  it('createPaymentCheckoutSession fails only with the documented codes', () => {
    type Codes = Exclude<Awaited<ReturnType<StripeProvider['createPaymentCheckoutSession']>>, { url: string }>['code'];
    expectTypeOf<Codes>().toEqualTypeOf<
      SchemaFailure['code'] | 'money.provider_amount' | 'money.out_of_range' | 'payments.idempotency_conflict'
    >();
  });
});
