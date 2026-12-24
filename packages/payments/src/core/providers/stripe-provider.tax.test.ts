// Fixture setup needs scalar IDs; stop before the scenario if entropy is unavailable.
/**
 * StripeProvider: tax transactions and tax settings against a fake HTTP layer
 *
 * A recorded sale must come from a real Stripe tax calculation, and the totals must be the ones Stripe
 * recorded, never zero or a guess. Settings errors must reach the caller.
 */
import { describe, expect, it } from 'vitest';

import { now } from '@arki/date';
import { FAILURE_ERROR_CODES, orThrow } from '@arki/failure';
import { Currency, money, UnknownCurrency, UnknownCurrencyError } from '@arki/money';

import type { Customer } from '../types.js';
import type { RecordedStripeRequest } from './stripe-test-support.js';
import { createCustomerId } from '../primitives.js';
import { TaxAddressIncomplete } from './provider-error.js';
import { createFakeStripeHttp, STRIPE_READ_AMOUNT_CASES, stripeProviderOf } from './stripe-test-support.js';

const customer: Customer = {
  id: orThrow(createCustomerId()),
  userId: 'usr_alice',
  providerCustomerId: 'cus_alice',
  provider: 'stripe',
  email: 'alice@example.com',
  name: null,
  defaultPaymentMethodId: null,
  metadata: null,
  createdAt: now(),
  updatedAt: now(),
};

function provider(respond: (request: RecordedStripeRequest) => { status?: number; body: unknown }) {
  const http = createFakeStripeHttp(respond);
  const stripe = stripeProviderOf(
    { apiKey: 'sk_test_fake', webhookSecret: 'whsec_fake', environment: 'sandbox' },
    {
      references: {
        findCustomerById: id => Promise.resolve(id === customer.id ? customer : null),
        findPlanById: () => Promise.resolve(null),
        findSubscriptionById: () => Promise.resolve(null),
        findPaymentById: () => Promise.resolve(null),
      },
      httpClient: http.client,
      maxNetworkRetries: 0,
    },
  );
  return { stripe, requests: http.requests };
}

const list = (data: unknown[]) => ({ object: 'list', url: '/v1/x', has_more: false, data });

/** A Stripe tax transaction with the given line items (amounts in Stripe's units). */
function transaction(
  id: string,
  currency: string,
  lines: { amount: number; amount_tax: number; tax_behavior: 'exclusive' | 'inclusive' }[],
) {
  return { id, object: 'tax.transaction', currency, line_items: list(lines) };
}

describe('createTaxTransaction', () => {
  it('returns the money failure when the recorded transaction is in a currency money does not know', async () => {
    const { stripe } = provider(request =>
      request.path === '/v1/tax/calculations'
        ? { body: { id: 'taxcalc_1', object: 'tax.calculation', currency: 'usd' } }
        : { body: transaction('tax_txn_1', 'zzz', [{ amount: 2000, amount_tax: 400, tax_behavior: 'exclusive' }]) },
    );

    const result = await stripe.createTaxTransaction({
      reference: 'order_8',
      type: 'sale',
      customerId: customer.id,
      currency: 'USD',
      lineItems: [{ amount: money('10.00', 'USD'), quantity: 2, reference: 'plan' }],
    });

    expect(UnknownCurrency.is(result)).toBe(true);
  });

  it('records a sale: calculates the tax, then records that calculation, and returns the recorded totals', async () => {
    const { stripe, requests } = provider(request =>
      request.path === '/v1/tax/calculations'
        ? { body: { id: 'taxcalc_1', object: 'tax.calculation', currency: 'usd' } }
        : {
            // 20% tax on top of 2 x 10.00 USD
            body: transaction('tax_txn_1', 'usd', [{ amount: 2000, amount_tax: 400, tax_behavior: 'exclusive' }]),
          },
    );

    const result = await orThrow(
      stripe.createTaxTransaction({
        reference: 'order_7',
        type: 'sale',
        customerId: customer.id,
        currency: 'USD',
        lineItems: [{ amount: money('10.00', 'USD'), quantity: 2, reference: 'plan' }],
        customerDetails: { address: { country: 'DE', postalCode: '10115' } },
      }),
    );

    expect(requests[0]).toMatchObject({
      method: 'POST',
      path: '/v1/tax/calculations',
      form: {
        currency: 'usd',
        customer: 'cus_alice',
        'line_items[0][amount]': '2000',
        'line_items[0][quantity]': '2',
        'customer_details[address][country]': 'DE',
        'customer_details[address][postal_code]': '10115',
      },
    });
    expect(requests[1]).toMatchObject({
      method: 'POST',
      path: '/v1/tax/transactions/create_from_calculation',
      form: { calculation: 'taxcalc_1', reference: 'order_7' },
    });
    expect(result.id).toBe('tax_txn_1');
    expect(result.amountTotal.toString()).toBe('24.00 USD');
    expect(result.taxAmountExclusive.toString()).toBe('4.00 USD');
    expect(result.taxAmountInclusive.toString()).toBe('0.00 USD');
  });

  it('keeps inclusive tax inside the total: it is already in the line amount', async () => {
    const { stripe } = provider(request =>
      request.path === '/v1/tax/calculations'
        ? { body: { id: 'taxcalc_1', object: 'tax.calculation', currency: 'eur' } }
        : { body: transaction('tax_txn_2', 'eur', [{ amount: 1200, amount_tax: 200, tax_behavior: 'inclusive' }]) },
    );

    const result = await orThrow(
      stripe.createTaxTransaction({
        reference: 'order_8',
        type: 'sale',
        currency: 'EUR',
        lineItems: [{ amount: money('12.00', 'EUR'), reference: 'plan' }],
      }),
    );

    expect(result.amountTotal.toString()).toBe('12.00 EUR');
    expect(result.taxAmountInclusive.toString()).toBe('2.00 EUR');
    expect(result.taxAmountExclusive.toString()).toBe('0.00 EUR');
  });

  it('reverses the whole original transaction for a refund with no line items', async () => {
    const { stripe, requests } = provider(() => ({
      body: transaction('tax_txn_r', 'usd', [{ amount: -2000, amount_tax: -400, tax_behavior: 'exclusive' }]),
    }));

    const result = await orThrow(
      stripe.createTaxTransaction({
        reference: 'refund_7',
        type: 'refund',
        currency: 'USD',
        originalTransactionId: 'tax_txn_1',
        lineItems: [],
      }),
    );

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      path: '/v1/tax/transactions/create_reversal',
      form: { mode: 'full', original_transaction: 'tax_txn_1', reference: 'refund_7' },
    });
    expect(result.amountTotal.toString()).toBe('-24.00 USD');
    expect(result.taxAmountExclusive.toString()).toBe('-4.00 USD');
  });

  it('reverses a refunded total with a negative flat amount for a partial refund', async () => {
    const { stripe, requests } = provider(() => ({
      body: transaction('tax_txn_r', 'usd', [{ amount: -500, amount_tax: -100, tax_behavior: 'exclusive' }]),
    }));

    await orThrow(
      stripe.createTaxTransaction({
        reference: 'refund_7',
        type: 'refund',
        currency: 'USD',
        originalTransactionId: 'tax_txn_1',
        lineItems: [{ amount: money('6.00', 'USD'), reference: 'plan' }],
      }),
    );

    expect(requests[0]?.form).toMatchObject({ mode: 'partial', flat_amount: '-600' });
  });

  it('returns money.provider_amount for a partial refund total Stripe cannot take, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));

    const reversal = await stripe.createTaxTransaction({
      reference: 'refund_negative',
      type: 'refund',
      currency: 'USD',
      originalTransactionId: 'tax_txn_1',
      lineItems: [{ amount: money('-6.00', 'USD'), reference: 'plan' }],
    });

    expect(reversal).toMatchObject({ code: 'money.provider_amount' });
    expect(requests).toHaveLength(0);
  });

  it('returns money.out_of_range for a sale line or a partial refund total past 2^53 of Stripe units, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));
    const tooLarge = money('100000000000000000', 'USD');

    const sale = await stripe.createTaxTransaction({
      reference: 'order_huge',
      type: 'sale',
      customerId: customer.id,
      currency: 'USD',
      lineItems: [{ amount: tooLarge, reference: 'plan' }],
    });
    const refund = await stripe.createTaxTransaction({
      reference: 'refund_huge',
      type: 'refund',
      currency: 'USD',
      originalTransactionId: 'tax_txn_1',
      lineItems: [{ amount: tooLarge, reference: 'plan' }],
    });

    expect(sale).toMatchObject({ code: 'money.out_of_range' });
    expect(refund).toMatchObject({ code: 'money.out_of_range' });
    expect(requests).toHaveLength(0);
  });

  it('returns payments.tax_address_incomplete for a sale whose address has no country, before calling Stripe', async () => {
    // The package's customerDetails input schema allows an address without a country
    const { stripe, requests } = provider(() => ({ body: {} }));

    const sale = await stripe.createTaxTransaction({
      reference: 'order_no_country',
      type: 'sale',
      currency: 'USD',
      lineItems: [{ amount: money('6.00', 'USD'), reference: 'plan' }],
      customerDetails: { address: { city: 'Springfield' } },
    });

    expect(TaxAddressIncomplete.is(sale)).toBe(true);
    expect(requests).toHaveLength(0);
  });

  it('returns money.provider_amount for a sale or a partial refund in a currency outside ISO 4217, before calling Stripe', async () => {
    // Stripe has no rule for a custom currency: the stripeAmountOf contract, not an UnknownCurrencyError throw
    const points = Currency.custom({ code: 'PTS', scale: 0 });
    const { stripe, requests } = provider(() => ({ body: {} }));

    const sale = await stripe.createTaxTransaction({
      reference: 'order_points',
      type: 'sale',
      currency: 'PTS',
      lineItems: [{ amount: money('5', points), reference: 'plan' }],
    });
    const refund = await stripe.createTaxTransaction({
      reference: 'refund_points',
      type: 'refund',
      currency: 'PTS',
      originalTransactionId: 'tax_txn_1',
      lineItems: [{ amount: money('5', points), reference: 'plan' }],
    });

    expect(sale).toMatchObject({ code: 'money.provider_amount' });
    expect(refund).toMatchObject({ code: 'money.provider_amount' });
    expect(requests).toHaveLength(0);
  });

  it('returns payments.reference_not_found for a sale with an unknown customerId, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));

    const sale = await stripe.createTaxTransaction({
      reference: 'order_ghost',
      type: 'sale',
      currency: 'USD',
      customerId: orThrow(createCustomerId()),
      lineItems: [{ amount: money('6.00', 'USD'), reference: 'plan' }],
    });

    expect(sale).toMatchObject({ code: 'payments.reference_not_found' });
    expect(requests).toHaveLength(0);
  });

  it.each([1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'a line quantity of %s breaks the stated precondition: an invariant failure before calling Stripe',
    async quantity => {
      const { stripe, requests } = provider(() => ({ body: {} }));
      const lineItems = [{ amount: money('10.99', 'USD'), quantity, reference: 'a' }];

      await expect(
        stripe.createTaxTransaction({ reference: 'r', type: 'sale', currency: 'USD', lineItems }),
      ).rejects.toMatchObject({
        code: FAILURE_ERROR_CODES.invariant,
      });
      await expect(
        stripe.createTaxTransaction({
          reference: 'r',
          type: 'refund',
          originalTransactionId: 'tax_1',
          currency: 'USD',
          lineItems,
        }),
      ).rejects.toMatchObject({ code: FAILURE_ERROR_CODES.invariant });
      expect(requests).toHaveLength(0);
    },
  );

  it('a line item in another currency than the call breaks the stated precondition, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));
    const lineItems = [{ amount: money('10.99', 'EUR'), reference: 'a' }];

    await expect(
      stripe.createTaxTransaction({ reference: 'r', type: 'sale', currency: 'USD', lineItems }),
    ).rejects.toMatchObject({
      code: FAILURE_ERROR_CODES.invariant,
    });
    await expect(
      stripe.createTaxTransaction({
        reference: 'r',
        type: 'refund',
        originalTransactionId: 'tax_1',
        currency: 'USD',
        lineItems,
      }),
    ).rejects.toMatchObject({ code: FAILURE_ERROR_CODES.invariant });
    await expect(stripe.calculateTax({ customerId: customer.id, currency: 'USD', lineItems })).rejects.toMatchObject({
      code: FAILURE_ERROR_CODES.invariant,
    });
    expect(requests).toHaveLength(0);
  });

  it('refuses a refund that does not say which sale it reverses, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));

    await expect(
      stripe.createTaxTransaction({ reference: 'r', type: 'refund', currency: 'USD', lineItems: [] }),
    ).rejects.toMatchObject({ name: 'PaymentProviderError', code: 'invalid_request' });
    expect(requests).toHaveLength(0);
  });

  it('shows a Stripe failure as PaymentProviderError instead of a made-up result', async () => {
    const { stripe } = provider(() => ({
      status: 400,
      body: { error: { type: 'invalid_request_error', message: 'Tax is not set up' } },
    }));

    await expect(
      stripe.createTaxTransaction({
        reference: 'order_9',
        type: 'sale',
        currency: 'USD',
        lineItems: [{ amount: money('1.00', 'USD'), reference: 'plan' }],
      }),
    ).rejects.toMatchObject({ name: 'PaymentProviderError', code: 'invalid_request' });
  });
});

describe('calculateTax', () => {
  it('returns payments.tax_address_incomplete for an address with no country, before calling Stripe', async () => {
    // Without a country no jurisdiction can be found: a guess would charge the wrong tax
    const { stripe, requests } = provider(() => ({ body: {} }));

    const quote = await stripe.calculateTax({
      customerId: customer.id,
      currency: 'USD',
      lineItems: [{ amount: money('6.00', 'USD'), reference: 'plan' }],
      customerDetails: { address: { postalCode: '94105' } },
    });

    expect(quote).toMatchObject({ code: 'payments.tax_address_incomplete' });
    expect(requests).toHaveLength(0);
  });

  it('returns schema.invalid_input for text Stripe cannot take or more than 1,000 line items, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));
    const item = { amount: money('6.00', 'USD'), reference: 'plan' };

    expect(
      await stripe.calculateTax({
        customerId: customer.id,
        currency: 'USD',
        lineItems: [{ ...item, taxCode: 'txcd_\u{D800}' }],
      }),
    ).toMatchObject({ code: 'schema.invalid_input' });
    expect(
      await stripe.calculateTax({
        customerId: customer.id,
        currency: 'USD',
        lineItems: Array.from({ length: 1001 }, () => item),
      }),
    ).toMatchObject({ code: 'schema.invalid_input' });
    expect(requests).toHaveLength(0);
  });

  it('returns money.provider_amount for a line amount Stripe cannot take, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));

    const quote = await stripe.calculateTax({
      customerId: customer.id,
      currency: 'KWD',
      lineItems: [{ amount: money('6.000', 'KWD'), reference: 'plan' }],
    });

    expect(quote).toMatchObject({ code: 'money.provider_amount' });
    expect(requests).toHaveLength(0);
  });

  it('returns money.provider_amount for a custom currency or a code outside ISO 4217, before calling Stripe', async () => {
    const points = Currency.custom({ code: 'PTS', scale: 0 });
    const { stripe, requests } = provider(() => ({ body: {} }));

    const custom = await stripe.calculateTax({
      customerId: customer.id,
      currency: 'PTS',
      lineItems: [{ amount: money('5', points), reference: 'plan' }],
    });
    const typo = await stripe.calculateTax({
      customerId: customer.id,
      currency: 'us',
      lineItems: [{ amount: money('5.00', 'USD'), reference: 'plan' }],
    });

    expect(custom).toMatchObject({ code: 'money.provider_amount' });
    expect(typo).toMatchObject({ code: 'money.provider_amount', cause: expect.any(UnknownCurrencyError) });
    expect(requests).toHaveLength(0);
  });

  it('returns money.out_of_range for a line amount past 2^53 of Stripe units, before calling Stripe', async () => {
    const { stripe, requests } = provider(() => ({ body: {} }));

    const quote = await stripe.calculateTax({
      customerId: customer.id,
      currency: 'USD',
      lineItems: [{ amount: money('100000000000000000', 'USD'), reference: 'plan' }],
    });

    expect(quote).toMatchObject({ code: 'money.out_of_range' });
    expect(requests).toHaveLength(0);
  });
});

describe('getTaxSettings', () => {
  it('reads the settings and the registrations from Stripe', async () => {
    const { stripe, requests } = provider(request =>
      request.path === '/v1/tax/settings'
        ? {
            body: {
              object: 'tax.settings',
              defaults: { tax_code: 'txcd_20030000' },
              head_office: {
                address: { country: 'DE', city: 'Berlin', postal_code: '10115', line1: null, state: null },
              },
            },
          }
        : {
            body: list([
              {
                id: 'taxreg_1',
                object: 'tax.registration',
                country: 'DE',
                status: 'active',
                country_options: { de: { type: 'standard' } },
              },
              {
                id: 'taxreg_2',
                object: 'tax.registration',
                country: 'FR',
                status: 'scheduled',
                country_options: { fr: { type: 'simplified' } },
              },
            ]),
          },
    );

    const settings = await stripe.getTaxSettings();

    // `head_office` and `status_details` are inline in the settings object: Stripe has nothing to expand
    // there, and asking for it is an error. The head office above came back without any expand.
    expect(requests[0]).toMatchObject({ path: '/v1/tax/settings' });
    expect(Object.keys(requests[0]?.form ?? {}).filter(key => key.startsWith('expand'))).toEqual([]);
    expect(requests[1]).toMatchObject({ path: '/v1/tax/registrations', form: { status: 'all' } });
    expect(settings).toEqual({
      defaultTaxCode: 'txcd_20030000',
      headOfficeLocation: { address: { country: 'DE', city: 'Berlin', postalCode: '10115' } },
      taxRegistrations: [
        { country: 'DE', type: 'standard', status: 'active' },
        { country: 'FR', type: 'simplified', status: 'scheduled' },
      ],
    });
  });

  it('says there is no head office when Stripe has none, instead of inventing a country', async () => {
    const { stripe } = provider(request =>
      request.path === '/v1/tax/settings'
        ? { body: { object: 'tax.settings', defaults: { tax_code: null }, head_office: null } }
        : { body: list([]) },
    );

    const settings = await stripe.getTaxSettings();

    expect(settings.headOfficeLocation).toBeUndefined();
    expect(settings.taxRegistrations).toEqual([]);
  });

  it('throws PaymentProviderError when Stripe fails, so the caller can tell', async () => {
    const { stripe } = provider(() => ({
      status: 401,
      body: { error: { type: 'authentication_error', message: 'Invalid API Key' } },
    }));

    await expect(stripe.getTaxSettings()).rejects.toMatchObject({
      name: 'PaymentProviderError',
      code: 'authentication',
    });
  });
});

describe('tax reports', () => {
  it('does not claim a Stripe report: Stripe Tax has no report endpoint', () => {
    const { stripe } = provider(() => ({ body: {} }));

    expect(stripe.features.taxReporting).toBe(false);
    expect('getTaxReport' in stripe).toBe(false);
  });
});

/**
 * Tax answers hold no minor-unit column, so the read cases apply: each Stripe amount money refuses is returned
 * with its exact `@arki/money` code. Every amount of the answer carries the bad value.
 */
describe('tax amounts Stripe sends that are not money', () => {
  const sale = {
    reference: 'order_9',
    type: 'sale' as const,
    currency: 'USD',
    lineItems: [{ amount: money('10.00', 'USD'), reference: 'plan' }],
  };

  it.each(STRIPE_READ_AMOUNT_CASES)('calculateTax returns %s for %s', async (code, _what, currency, amount) => {
    const breakdown = { amount, jurisdiction: { display_name: 'Berlin', country: 'DE', level: 'country' } };
    const { stripe } = provider(() => ({
      body: {
        id: 'taxcalc_1',
        object: 'tax.calculation',
        currency,
        amount_total: amount,
        tax_amount_exclusive: amount,
        tax_amount_inclusive: amount,
        line_items: list([{ tax_breakdown: [breakdown] }]),
      },
    }));

    expect(
      await stripe.calculateTax({ customerId: customer.id, currency: 'USD', lineItems: sale.lineItems }),
    ).toMatchObject({ code });
  });

  it.each(STRIPE_READ_AMOUNT_CASES)('createTaxTransaction returns %s for %s', async (code, _what, currency, amount) => {
    const { stripe } = provider(request =>
      request.path === '/v1/tax/calculations'
        ? { body: { id: 'taxcalc_1', object: 'tax.calculation', currency: 'usd' } }
        : {
            body: {
              id: 'tax_txn_1',
              object: 'tax.transaction',
              currency,
              line_items: list([{ amount, amount_tax: amount, tax_behavior: 'exclusive' }]),
            },
          },
    );

    expect(await stripe.createTaxTransaction(sale)).toMatchObject({ code });
  });
});
