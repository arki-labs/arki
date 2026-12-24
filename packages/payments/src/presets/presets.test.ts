// Fixture setup needs scalar IDs; stop before the scenario if entropy is unavailable.
import type { FailureOf } from '@arki/failure';
import { FAILURE_ERROR_CODES, InvalidInput, orThrow } from '@arki/failure';
import { RandomSourceUnavailable } from '@arki/contracts';
import { CommandConflict } from '@arki/journal';

/**
 * The two webhook presets on the journal
 *
 * Flow: provider webhook → preset maps the delivery → `writes.syncSubscription`
 *       → journal event → `subscriptions` row, in one transaction.
 *
 * Providers send the same delivery more than once. These tests pin that the
 * first delivery leaves one event next to the row, that a repeat leaves none
 * (so the history of a subscription holds real changes only), and that a real
 * change leaves exactly one `SubscriptionSynced` with what the provider said.
 */
import type { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { fromMillis, fromUnix, instant, toDate } from '@arki/date';

import type { CoreWrites } from '../core/journal.js';
import type { SubscriptionStatus } from '../core/primitives.js';
import type { PaymentProviderType, Subscription } from '../core/types.js';
import type { AppDb } from '../test-support.js';
import type { RevenueCatEvent } from './revenuecat.js';
import type { SubscriptionBilling, projectStripeSubscription } from './subscription.js';
import * as subscriptionIds from '../core/primitives.js';
import { createSubscriptionId } from '../core/primitives.js';
import { createFakeStripeHttp, stripeProviderOf } from '../core/providers/stripe-test-support.js';
import { PaymentRepository } from '../core/repository.js';
import { coreReads, runnerOn } from '../service-test-support.js';
import {
  adminId,
  core,
  countEvents,
  customerId,
  eventTypesOf,
  openDb,
  planId,
  typed,
  userId,
  users,
} from '../test-support.js';
import { InvalidWebhookSignature } from '../core/providers/provider-error.js';
import {
  PriceNotConfigured,
  SubscriptionWithoutItems,
  UnknownProviderCustomer,
  UnknownSubscriptionStatus,
} from './failures.js';
import { projectRevenueCatEvent, revenueCatWebhookSchema, verifyRevenueCatAuth } from './revenuecat.js';
import { createSubscriptionBilling, getEntitlement } from './subscription.js';

const { customers, subscriptions } = core;

let db: AppDb;
let client: PGlite;
let writes: CoreWrites;

beforeAll(async () => {
  ({ db, client } = await openDb());
  writes = typed.core.writes(runnerOn(db));
});

afterAll(async () => {
  await client.close();
});

async function rowOf(providerSubscriptionId: string) {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.providerSubscriptionId, providerSubscriptionId));

  if (!row) {
    throw new Error(`no subscription stored for ${providerSubscriptionId}`);
  }

  return row;
}

function rowsOf(providerSubscriptionId: string) {
  return db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, providerSubscriptionId));
}

/** A delivery the preset must refuse: it returns a failure, and no event or row is written. */
async function expectRefused(delivery: Promise<unknown>, providerSubscriptionId: string) {
  const before = await countEvents(db);

  const failure = await delivery;

  expect(await countEvents(db)).toBe(before);
  expect(await rowsOf(providerSubscriptionId)).toHaveLength(0);
  return failure;
}

describe('Stripe: createSubscriptionBilling().handleWebhook', () => {
  const WEBHOOK_SECRET = 'whsec_presets_test';
  const PRICE_ID = 'price_pro_monthly';
  const JAN_1 = Date.UTC(2026, 0, 1) / 1000;
  const JAN_8 = Date.UTC(2026, 0, 8) / 1000;
  const FEB_1 = Date.UTC(2026, 1, 1) / 1000;
  const MAR_1 = Date.UTC(2026, 2, 1) / 1000;

  // No network: the provider only checks the signature, and the signature is made here.
  const stripe = new Stripe('sk_test_presets');
  const provider = stripeProviderOf({
    apiKey: 'sk_test_presets',
    webhookSecret: WEBHOOK_SECRET,
    environment: 'sandbox',
  });

  let billing: SubscriptionBilling;

  beforeAll(() => {
    billing = orThrow(createSubscriptionBilling({
      provider,
      repo: {
        ...coreReads(db),
        async findCustomerByProviderCustomerId(providerCustomerId: string, providerType: PaymentProviderType) {
          const [customer] = await db
            .select()
            .from(customers)
            .where(and(eq(customers.providerCustomerId, providerCustomerId), eq(customers.provider, providerType)));

          return customer ?? null;
        },
        createCustomer: () => Promise.reject(new Error('checkout is not part of these tests')),
      },
      writes,
      prices: [{ priceId: PRICE_ID, planId }],
      urls: { success: 'https://app.test/pro?status=success', cancel: 'https://app.test/pro?status=cancelled' },
    }));
  });

  type SubscriptionEventType =
    | 'customer.subscription.created'
    | 'customer.subscription.updated'
    | 'customer.subscription.deleted';

  /** The `Stripe-Signature` header Stripe would send for this body, signed with `secret`. */
  function sign(payload: string, secret = WEBHOOK_SECRET) {
    return stripe.webhooks.generateTestHeaderString({ payload, secret });
  }

  /** The body of one `customer.subscription.*` event, shaped as Stripe sends it. */
  function subscriptionEvent(type: SubscriptionEventType, subscriptionId: string, changes: Record<string, unknown> = {}) {
    return JSON.stringify({
      id: 'evt_presets_test',
      object: 'event',
      type,
      data: {
        object: {
          id: subscriptionId,
          object: 'subscription',
          customer: 'cus_test',
          status: 'trialing',
          items: {
            data: [{ current_period_start: JAN_1, current_period_end: FEB_1, price: { id: PRICE_ID } }],
          },
          trial_start: JAN_1,
          trial_end: JAN_8,
          cancel_at_period_end: false,
          canceled_at: null,
          metadata: { userId },
          ...changes,
        },
      },
    });
  }

  /** One signed `customer.subscription.*` delivery. */
  function deliver(type: SubscriptionEventType, subscriptionId: string, changes: Record<string, unknown> = {}) {
    const payload = subscriptionEvent(type, subscriptionId, changes);

    return billing.handleWebhook(payload, sign(payload));
  }

  it.each([
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
  ] as const)('%s returns an ID refusal without acknowledging or writing the subscription', async type => {
    const before = await countEvents(db);
    const refused = RandomSourceUnavailable();
    const generate = vi.spyOn(subscriptionIds, 'createSubscriptionId').mockReturnValue(refused);
    try {
      expect(await deliver(type, `sub_no_entropy_${type}`)).toBe(refused);
    } finally {
      generate.mockRestore();
    }
    expect(await countEvents(db)).toBe(before);
    expect(await rowsOf(`sub_no_entropy_${type}`)).toEqual([]);
  });

  it('returns the exact journal refusal instead of acknowledging the event', async () => {
    const before = await countEvents(db);
    const refused = CommandConflict({ detail: 'subscription write refused' });
    const sync = vi.spyOn(writes, 'syncSubscription').mockResolvedValue(refused);
    try {
      expect(await deliver('customer.subscription.updated', 'sub_refused')).toBe(refused);
    } finally {
      sync.mockRestore();
    }
    expect(await countEvents(db)).toBe(before);
    expect(await rowsOf('sub_refused')).toEqual([]);
  });

  it('the first delivery creates the row for the owner of the Stripe customer and leaves one event', async () => {
    const before = await countEvents(db);

    const result = await deliver('customer.subscription.created', 'sub_first');

    expect(result).toEqual({ handled: true, type: 'customer.subscription.created' });
    const row = await rowOf('sub_first');
    expect(row).toMatchObject({
      userId,
      customerId,
      planId,
      status: 'trialing',
      currentPeriodStart: fromUnix(JAN_1),
      currentPeriodEnd: fromUnix(FEB_1),
      trialStart: fromUnix(JAN_1),
      trialEnd: fromUnix(JAN_8),
      cancelAtPeriodEnd: false,
      canceledAt: null,
      metadata: { userId },
      version: 1,
    });
    expect(await eventTypesOf(db, 'subscription', row.id)).toEqual(['SubscriptionCreated']);
    expect(await countEvents(db)).toBe(before + 1);
  });

  it('an identical second delivery writes no event and keeps one row', async () => {
    await orThrow(deliver('customer.subscription.created', 'sub_repeat'));
    const first = await rowOf('sub_repeat');
    const before = await countEvents(db);

    const result = await deliver('customer.subscription.created', 'sub_repeat');

    expect(orThrow(result).handled).toBe(true);
    expect(await countEvents(db)).toBe(before);
    expect(await rowOf('sub_repeat')).toEqual(first);
    const rows = await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, 'sub_repeat'));
    expect(rows).toHaveLength(1);
  });

  it('a changed delivery writes exactly one SubscriptionSynced', async () => {
    await orThrow(deliver('customer.subscription.created', 'sub_renewed'));
    const before = await countEvents(db);

    await orThrow(deliver('customer.subscription.updated', 'sub_renewed', {
      status: 'active',
      items: { data: [{ current_period_start: FEB_1, current_period_end: MAR_1, price: { id: PRICE_ID } }] },
    }));

    const row = await rowOf('sub_renewed');
    expect(row).toMatchObject({
      status: 'active',
      currentPeriodStart: fromUnix(FEB_1),
      currentPeriodEnd: fromUnix(MAR_1),
      version: 2,
    });
    expect(await eventTypesOf(db, 'subscription', row.id)).toEqual(['SubscriptionCreated', 'SubscriptionSynced']);
    expect(await countEvents(db)).toBe(before + 1);
  });

  it('a status change is stored as Stripe reports it, with Stripe’s own cancel time', async () => {
    await orThrow(deliver('customer.subscription.created', 'sub_status', { status: 'active' }));

    await orThrow(deliver('customer.subscription.updated', 'sub_status', { status: 'past_due' }));
    const pastDue = await rowOf('sub_status');
    expect(pastDue.status).toBe('past_due');

    await orThrow(deliver('customer.subscription.deleted', 'sub_status', { status: 'canceled', canceled_at: JAN_8 }));

    const row = await rowOf('sub_status');
    expect(row).toMatchObject({ status: 'canceled', canceledAt: fromUnix(JAN_8), version: 3 });
    expect(await eventTypesOf(db, 'subscription', row.id)).toEqual([
      'SubscriptionCreated',
      'SubscriptionSynced',
      'SubscriptionSynced',
    ]);
  });

  it('a subscription of a Stripe customer we do not know is rejected and nothing is written', async () => {
    // Inventing an owner would hand Pro to nobody, or to the wrong user.
    const failure = await expectRefused(
      deliver('customer.subscription.created', 'sub_orphan', { customer: 'cus_unknown' }),
      'sub_orphan',
    );

    expect(UnknownProviderCustomer.is(failure)).toBe(true);
    expect(failure).toMatchObject({ code: 'payments.unknown_provider_customer', data: { providerCustomerId: 'cus_unknown' } });
  });

  it('a delivery signed with another secret is rejected and nothing is written', async () => {
    // Anyone can POST to the webhook URL; only Stripe knows the secret.
    const payload = subscriptionEvent('customer.subscription.created', 'sub_forged');

    const failure = await expectRefused(billing.handleWebhook(payload, sign(payload, 'whsec_someone_else')), 'sub_forged');

    expect(InvalidWebhookSignature.is(failure)).toBe(true);
    expect(failure).toMatchObject({ code: 'payments.invalid_signature' });
    expect(InvalidWebhookSignature.is(failure) && failure.cause).toBeInstanceOf(Stripe.errors.StripeSignatureVerificationError);
  });

  it('a body changed after Stripe signed it is rejected and nothing is written', async () => {
    const signed = subscriptionEvent('customer.subscription.created', 'sub_tampered');
    const tampered = subscriptionEvent('customer.subscription.created', 'sub_tampered', { status: 'active' });

    const failure = await expectRefused(billing.handleWebhook(tampered, sign(signed)), 'sub_tampered');

    expect(failure).toMatchObject({ code: 'payments.invalid_signature' });
  });

  it('a delivery with no signature header is rejected and nothing is written', async () => {
    const payload = subscriptionEvent('customer.subscription.created', 'sub_unsigned');

    const failure = await expectRefused(billing.handleWebhook(payload, ''), 'sub_unsigned');

    expect(failure).toMatchObject({ code: 'payments.invalid_signature' });
  });

  it('a price the app does not sell is rejected by name and nothing is written', async () => {
    // Granting Pro for an unknown price would hand out a plan nobody configured.
    const failure = await expectRefused(
      deliver('customer.subscription.created', 'sub_other_price', {
        items: { data: [{ current_period_start: JAN_1, current_period_end: FEB_1, price: { id: 'price_elsewhere' } }] },
      }),
      'sub_other_price',
    );

    expect(PriceNotConfigured.is(failure)).toBe(true);
    expect(failure).toMatchObject({ code: 'payments.price_not_configured', data: { priceId: 'price_elsewhere' } });
  });

  it('a subscription with no items has no price or period, so it is rejected and nothing is written', async () => {
    const failure = await expectRefused(
      deliver('customer.subscription.created', 'sub_no_price', { items: { data: [] } }),
      'sub_no_price',
    );

    expect(SubscriptionWithoutItems.is(failure)).toBe(true);
    expect(failure).toMatchObject({
      code: 'payments.subscription_without_items',
      data: { providerSubscriptionId: 'sub_no_price' },
    });
  });

  it('a status Stripe adds later is rejected loudly instead of being guessed', async () => {
    const failure = await expectRefused(
      deliver('customer.subscription.created', 'sub_new_status', { status: 'on_vacation' }),
      'sub_new_status',
    );

    expect(UnknownSubscriptionStatus.is(failure)).toBe(true);
    expect(failure).toMatchObject({ code: 'payments.unknown_subscription_status', data: { status: 'on_vacation' } });
  });

  // A webhook body is outside data: a time `fromUnix` cannot read must come back as the schema's
  // failure the route rejects, never as a RangeError thrown out of the handler
  it.each([
    ['a trial end past year 9999', { trial_end: 1e300 }],
    ['a fractional cancel time', { canceled_at: 1.5 }],
    ['a period end JSON reads as Infinity', { items: { data: [{ current_period_start: JAN_1, current_period_end: 'INFINITY', price: { id: PRICE_ID } }] } }],
  ])('%s is rejected as schema.invalid_input and nothing is written', async (_case, changes) => {
    const subscriptionId = `sub_bad_time_${String(_case.length)}`;
    const payload = subscriptionEvent('customer.subscription.created', subscriptionId, changes).replace('"INFINITY"', '1e400');

    const failure = await expectRefused(billing.handleWebhook(payload, sign(payload)), subscriptionId);

    expect(InvalidInput.is(failure)).toBe(true);
    expect(failure).toMatchObject({ code: 'schema.invalid_input' });
  });

  it('a signed event that is not a subscription change is acknowledged as not handled and writes nothing', async () => {
    const payload = JSON.stringify({
      id: 'evt_invoice',
      object: 'event',
      type: 'invoice.paid',
      data: { object: { id: 'in_test', object: 'invoice', customer: 'cus_test' } },
    });
    const before = await countEvents(db);

    const result = await billing.handleWebhook(payload, sign(payload));

    expect(result).toEqual({ handled: false, type: 'invoice.paid' });
    expect(await countEvents(db)).toBe(before);
  });

  it.each([
    ['no items list', { items: undefined }],
    ['an item with no price', { items: { data: [{ current_period_start: JAN_1, current_period_end: FEB_1 }] } }],
    ['no customer', { customer: undefined }],
    ['a customer id with U+0000', { customer: 'cus_\u0000' }],
  ])('a signed subscription body with %s is schema.invalid_input, not a TypeError, and nothing is written', async (what, changes) => {
    const id = `sub_malformed_${what.replaceAll(' ', '_')}`;
    const failure = await expectRefused(deliver('customer.subscription.created', id, changes), id);

    expect(failure).toMatchObject({ code: 'schema.invalid_input' });
  });

  it('a user with no subscription rows is on the free tier', async () => {
    expect(await billing.getEntitlement(adminId)).toEqual({ tier: 'free' });
  });

  it('a checkout for a price the app does not sell is refused before any customer or Stripe request', async () => {
    // The price id often comes from the client: selling an unconfigured price would grant no plan.
    const findCustomer = vi.spyOn(provider, 'createCustomer');
    try {
      const failure = await billing.createCheckoutSession({ userId, email: 'a@example.com', priceId: 'price_elsewhere' });

      expect(PriceNotConfigured.is(failure)).toBe(true);
      expect(failure).toMatchObject({ code: 'payments.price_not_configured', data: { priceId: 'price_elsewhere' } });
      expect(findCustomer).not.toHaveBeenCalled();
    } finally {
      findCustomer.mockRestore();
    }
  });
});

describe('Stripe: createSubscriptionBilling().createCheckoutSession for a user with no customer yet', () => {
  /** Billing on the test database, with Stripe answering every customer it is asked to create as `stripeCustomerId`. */
  function billingWhereStripeCreates(stripeCustomerId: string) {
    const http = createFakeStripeHttp(request =>
      request.path === '/v1/customers'
        ? { body: { id: stripeCustomerId, object: 'customer', created: 1_767_225_600 } }
        : { body: { id: 'cs_test', object: 'checkout.session', url: 'https://checkout.stripe.test/cs_test' } },
    );
    const provider = stripeProviderOf(
      { apiKey: 'sk_test_fake', webhookSecret: 'whsec_fake', environment: 'sandbox' },
      { httpClient: http.client, maxNetworkRetries: 0 },
    );
    const billing = orThrow(createSubscriptionBilling({
      provider,
      repo: new PaymentRepository(db, core),
      writes,
      prices: [{ priceId: 'price_pro_monthly', planId }],
      urls: { success: 'https://app.test/ok', cancel: 'https://app.test/cancel' },
    }));
    return { billing, requests: http.requests };
  }

  // A bad trial failed every checkout at Stripe, or (NaN) went out as no trial at all: it is a boot fault now
  it.each([0, 1.5, Number.NaN, 731])('a trialDays of %s is returned as payments.configuration_invalid when the preset is built', trialDays => {
    const provider = stripeProviderOf({ apiKey: 'sk_test_fake', webhookSecret: 'whsec_fake', environment: 'sandbox' });
    expect(
      createSubscriptionBilling({
        provider,
        repo: new PaymentRepository(db, core),
        writes,
        prices: [{ priceId: 'price_pro_monthly', planId }],
        urls: { success: 'https://app.test/ok', cancel: 'https://app.test/cancel' },
        trialDays,
      }),
    ).toMatchObject({ code: 'payments.configuration_invalid' });
  });

  it('an email the customers row cannot hold is refused before Stripe makes a customer', async () => {
    const owner = 'usr_checkout_long_email';
    await db.insert(users).values({ id: owner });
    const { billing, requests } = billingWhereStripeCreates('cus_never_made');

    const failure = await billing.createCheckoutSession({
      userId: owner,
      email: `${'a'.repeat(250)}@example.com`,
      priceId: 'price_pro_monthly',
    });

    expect(failure).toMatchObject({ code: 'schema.invalid_input' });
    // No Stripe customer is left behind without a local row
    expect(requests).toEqual([]);
  });

  // A U+0000 user id made a Stripe customer, then the customers row refused it (a Stripe customer with no local row);
  // a lone surrogate made the provider throw. Both are refused now before any Stripe request
  it.each([
    ['U+0000', 'usr_a\u0000b'],
    ['a lone surrogate', 'usr_a\u{D800}'],
  ] as const)('a user id holding %s is refused as schema.invalid_input before Stripe makes a customer', async (_what, owner) => {
    const { billing, requests } = billingWhereStripeCreates('cus_never_made_for_bad_id');

    const failure = await billing.createCheckoutSession({ userId: owner, email: 'bad-id@example.com', priceId: 'price_pro_monthly' });

    expect(failure).toMatchObject({ code: 'schema.invalid_input' });
    expect(requests).toEqual([]);
  });

  it('a Stripe customer that belongs to another user is returned as customer_conflict', async () => {
    const owner = 'usr_checkout_conflict';
    await db.insert(users).values({ id: owner });
    // `cus_test` is the provider customer of the fixture user
    const { billing } = billingWhereStripeCreates('cus_test');

    const failure = await billing.createCheckoutSession({ userId: owner, email: 'c@example.com', priceId: 'price_pro_monthly' });

    expect(failure).toMatchObject({
      code: 'payments.customer_conflict',
      data: { userId: owner, providerCustomerId: 'cus_test', existingCustomerId: null },
    });
  });

  it('a customer id that cannot be made is returned before Stripe is asked', async () => {
    const owner = 'usr_checkout_no_entropy';
    await db.insert(users).values({ id: owner });
    const { billing, requests } = billingWhereStripeCreates('cus_no_entropy');
    const refused = RandomSourceUnavailable();
    const generate = vi.spyOn(subscriptionIds, 'createCustomerId').mockReturnValue(refused);
    try {
      expect(await billing.createCheckoutSession({ userId: owner, email: 'n@example.com', priceId: 'price_pro_monthly' })).toBe(refused);
    } finally {
      generate.mockRestore();
    }
    expect(requests).toEqual([]);
  });
});

/** `getEntitlement` over rows as `findSubscriptionsByUserId` returns them: newest first. */
function entitlementOf(...newestFirst: Subscription[]) {
  return getEntitlement({ findSubscriptionsByUserId: () => Promise.resolve(newestFirst) }, userId);
}

describe('getEntitlement', () => {
  const JAN_1 = instant('2026-01-01T00:00:00.000Z');
  const JAN_8 = instant('2026-01-08T00:00:00.000Z');
  const FEB_1 = instant('2026-02-01T00:00:00.000Z');

  function subscription(status: SubscriptionStatus, changes: Partial<Subscription> = {}): Subscription {
    return {
      id: orThrow(createSubscriptionId()),
      userId,
      planId,
      customerId,
      providerSubscriptionId: `sub_${status}`,
      status,
      currentPeriodStart: JAN_1,
      currentPeriodEnd: FEB_1,
      trialStart: null,
      trialEnd: null,
      canceledAt: null,
      cancelAtPeriodEnd: false,
      metadata: null,
      createdAt: JAN_1,
      updatedAt: JAN_1,
      ...changes,
    };
  }

  it('an active subscription grants Pro until the end of its period', async () => {
    expect(await entitlementOf(subscription('active', { cancelAtPeriodEnd: true }))).toEqual({
      tier: 'pro',
      status: 'active',
      renews: FEB_1,
      cancelAtPeriodEnd: true,
      trialEnd: null,
    });
  });

  it('a user id holding U+0000 names no user, so it is free and no row is asked for', async () => {
    let asked = false;
    const repo = {
      findSubscriptionsByUserId: () => {
        asked = true;
        return Promise.resolve([]);
      },
    };

    expect(await getEntitlement(repo, 'usr_\u0000')).toEqual({ tier: 'free' });
    expect(asked).toBe(false);
  });

  it('a trialing subscription grants Pro, so the trial meant to sell Pro actually shows it', async () => {
    expect(await entitlementOf(subscription('trialing', { trialStart: JAN_1, trialEnd: JAN_8 }))).toEqual({
      tier: 'pro',
      status: 'trialing',
      renews: FEB_1,
      cancelAtPeriodEnd: false,
      trialEnd: JAN_8,
    });
  });

  it('a past-due subscription alone does not grant Pro', async () => {
    expect(await entitlementOf(subscription('past_due'))).toEqual({ tier: 'free' });
  });

  it('a newer canceled subscription does not hide an older one that is still active', async () => {
    const canceled = subscription('canceled', { canceledAt: JAN_8 });
    const active = subscription('active');

    expect(await entitlementOf(canceled, active)).toMatchObject({ tier: 'pro', status: 'active' });
  });
});

/** A RevenueCat webhook body for a renewal of the test user, with `event` fields on top. */
function body(event: Record<string, unknown>) {
  return { event: { type: 'RENEWAL', app_user_id: userId, ...event } };
}

describe('revenueCatWebhookSchema', () => {
  it.each([
    ['a time past year 9999', { purchased_at_ms: 1e300 }],
    ['a fraction of a millisecond', { purchased_at_ms: 1.5 }],
    ['a negative time', { expiration_at_ms: -1 }],
    ['an expiration past year 9999', { expiration_at_ms: 9e15 }],
  ])('refuses %s, which fromMillis would throw on', (_label, times) => {
    expect(revenueCatWebhookSchema.safeParse(body(times)).success).toBe(false);
  });

  it('keeps times in year 9999, and the projector stores them without throwing', async () => {
    expect(revenueCatWebhookSchema.safeParse(body({ purchased_at_ms: 253_402_300_799_999 })).success).toBe(true);
    // Mid-year: Postgres prints the very last millisecond as year 10000 in a time zone east of UTC
    const midYear = Date.UTC(9999, 5, 1);
    const parsed = revenueCatWebhookSchema.parse(
      body({ original_transaction_id: 'rc_year_9999', purchased_at_ms: midYear, expiration_at_ms: midYear }),
    );

    const result = await projectRevenueCatEvent({ writes, event: parsed.event, customer: { id: customerId, userId }, planId });

    expect(result).toEqual({ handled: true });
    const row = await rowOf('rc_year_9999');
    expect(toDate(row.currentPeriodEnd).getUTCFullYear()).toBe(9999);
  });

  it('returns the journal refusal, never a throw, when the 100-year stand-in end passes year 9999', async () => {
    const parsed = revenueCatWebhookSchema.parse(
      body({ original_transaction_id: 'rc_past_9999', purchased_at_ms: 253_402_300_799_999, expiration_at_ms: null }),
    );

    const result = await projectRevenueCatEvent({ writes, event: parsed.event, customer: { id: customerId, userId }, planId });

    expect(result).toMatchObject({ code: 'schema.invalid_input' });
    expect(await rowsOf('rc_past_9999')).toEqual([]);
  });
});

describe('verifyRevenueCatAuth', () => {
  const SECRET = 'Bearer rc_shared_secret';

  it('accepts the exact header configured in RevenueCat', () => {
    expect(verifyRevenueCatAuth(SECRET, SECRET)).toBe(true);
  });

  it('rejects everything when no secret is configured, so an unset env var cannot open the webhook', () => {
    expect(verifyRevenueCatAuth('', '')).toBe(false);
    expect(verifyRevenueCatAuth(SECRET, '')).toBe(false);
  });

  it('rejects a request with no Authorization header', () => {
    expect(verifyRevenueCatAuth(null, SECRET)).toBe(false);
  });

  it('rejects a header of another length without throwing', () => {
    expect(verifyRevenueCatAuth('Bearer short', SECRET)).toBe(false);
  });

  it('rejects a header of the same length with different content', () => {
    const forged = SECRET.slice(0, -1) + 'X';
    expect(forged).toHaveLength(SECRET.length);

    expect(verifyRevenueCatAuth(forged, SECRET)).toBe(false);
  });
});

describe('RevenueCat: projectRevenueCatEvent', () => {
  const JAN_1 = Date.UTC(2026, 0, 1);
  const FEB_1 = Date.UTC(2026, 1, 1);
  const MAR_1 = Date.UTC(2026, 2, 1);

  afterEach(() => {
    vi.useRealTimers();
  });

  function deliver(transactionId: string, changes: Partial<RevenueCatEvent> = {}) {
    return projectRevenueCatEvent({
      writes,
      event: {
        type: 'INITIAL_PURCHASE',
        app_user_id: userId,
        product_id: 'pro_monthly',
        period_type: 'NORMAL',
        purchased_at_ms: JAN_1,
        expiration_at_ms: FEB_1,
        store: 'APP_STORE',
        environment: 'SANDBOX',
        original_transaction_id: transactionId,
        ...changes,
      },
      customer: { id: customerId, userId },
      planId,
    });
  }

  // `fromMillis` used to throw a raw RangeError for a hand-built time; the documented precondition fails first now
  it.each([
    ['a fraction of a millisecond', { purchased_at_ms: 1.5 }],
    ['NaN', { expiration_at_ms: Number.NaN }],
    ['a time past year 9999', { expiration_at_ms: 9e15 }],
  ])('an event built by hand with %s breaks the stated precondition, and nothing is written', async (_label, times) => {
    const before = await countEvents(db);

    await expect(deliver('rc_hand_built_time', times)).rejects.toMatchObject({ code: FAILURE_ERROR_CODES.invariant });

    expect(await rowsOf('rc_hand_built_time')).toEqual([]);
    expect(await countEvents(db)).toBe(before);
  });

  // Event data is jsonb: a lone surrogate failed the insert with a raw 22P02 (db.transaction_rejected)
  it.each([
    ['the transaction id', { original_transaction_id: 'rc_lone_\u{D800}' }],
    ['the store', { store: '\u{D800}' }],
  ])('a lone surrogate in %s is returned as schema.invalid_input, and nothing is written', async (_where, changes) => {
    const before = await countEvents(db);

    expect(await deliver('rc_lone_store', changes)).toMatchObject({ code: 'schema.invalid_input' });

    expect(await rowsOf('rc_lone_store')).toEqual([]);
    expect(await countEvents(db)).toBe(before);
  });

  it('returns an ID refusal without acknowledging or writing the native subscription', async () => {
    const before = await countEvents(db);
    const refused = RandomSourceUnavailable();
    const generate = vi.spyOn(subscriptionIds, 'createSubscriptionId').mockReturnValue(refused);
    try {
      expect(await deliver('rc_no_entropy')).toBe(refused);
    } finally {
      generate.mockRestore();
    }
    expect(await countEvents(db)).toBe(before);
    expect(await rowsOf('rc_no_entropy')).toEqual([]);
  });

  it('returns the exact journal refusal instead of acknowledging the native event', async () => {
    const before = await countEvents(db);
    const refused = CommandConflict({ detail: 'native subscription write refused' });
    const sync = vi.spyOn(writes, 'syncSubscription').mockResolvedValue(refused);
    try {
      expect(await deliver('rc_refused')).toBe(refused);
    } finally {
      sync.mockRestore();
    }
    expect(await countEvents(db)).toBe(before);
    expect(await rowsOf('rc_refused')).toEqual([]);
  });

  it('the first delivery creates the row and leaves one event', async () => {
    const before = await countEvents(db);

    const result = await deliver('rc_first');

    expect(result).toEqual({ handled: true });
    const row = await rowOf('rc_first');
    expect(row).toMatchObject({
      userId,
      customerId,
      planId,
      status: 'active',
      currentPeriodStart: fromMillis(JAN_1),
      currentPeriodEnd: fromMillis(FEB_1),
      trialStart: null,
      trialEnd: null,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      metadata: { provider: 'revenuecat', store: 'APP_STORE', environment: 'SANDBOX' },
      version: 1,
    });
    expect(await eventTypesOf(db, 'subscription', row.id)).toEqual(['SubscriptionCreated']);
    expect(await countEvents(db)).toBe(before + 1);
  });

  it('an identical second delivery writes no event', async () => {
    await orThrow(deliver('rc_repeat'));
    const first = await rowOf('rc_repeat');
    const before = await countEvents(db);

    const result = await deliver('rc_repeat');

    expect(result).toEqual({ handled: true });
    expect(await countEvents(db)).toBe(before);
    expect(await rowOf('rc_repeat')).toEqual(first);
  });

  it('a renewal writes exactly one SubscriptionSynced with the new period', async () => {
    await orThrow(deliver('rc_renewed'));
    const before = await countEvents(db);

    await orThrow(deliver('rc_renewed', { type: 'RENEWAL', purchased_at_ms: FEB_1, expiration_at_ms: MAR_1 }));

    const row = await rowOf('rc_renewed');
    expect(row).toMatchObject({
      status: 'active',
      currentPeriodStart: fromMillis(FEB_1),
      currentPeriodEnd: fromMillis(MAR_1),
      version: 2,
    });
    expect(await eventTypesOf(db, 'subscription', row.id)).toEqual(['SubscriptionCreated', 'SubscriptionSynced']);
    expect(await countEvents(db)).toBe(before + 1);
  });

  it('a repeated expiration writes no event and keeps the first cancel time', async () => {
    // RevenueCat sends no cancel time, so the preset stamps "now" on every delivery.
    // Only the clock is faked: the database keeps its real timers.
    const firstSeen = instant('2026-02-01T10:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(toDate(firstSeen));
    await orThrow(deliver('rc_expired'));

    await orThrow(deliver('rc_expired', { type: 'EXPIRATION' }));
    const canceled = await rowOf('rc_expired');
    expect(canceled).toMatchObject({ status: 'canceled', canceledAt: firstSeen, version: 2 });
    const before = await countEvents(db);

    vi.setSystemTime(new Date('2026-02-01T11:00:00.000Z'));
    const result = await deliver('rc_expired', { type: 'EXPIRATION' });

    expect(result).toEqual({ handled: true });
    expect(await countEvents(db)).toBe(before);
    expect(await rowOf('rc_expired')).toEqual(canceled);
    expect(await eventTypesOf(db, 'subscription', canceled.id)).toEqual(['SubscriptionCreated', 'SubscriptionSynced']);
  });

  it('a purchase inside a trial period is stored as trialing with the trial window', async () => {
    await orThrow(deliver('rc_trial', { period_type: 'TRIAL' }));

    expect(await rowOf('rc_trial')).toMatchObject({
      status: 'trialing',
      trialStart: fromMillis(JAN_1),
      trialEnd: fromMillis(FEB_1),
      cancelAtPeriodEnd: false,
    });
  });

  it('a cancellation keeps access until the period ends', async () => {
    await orThrow(deliver('rc_cancel'));

    await orThrow(deliver('rc_cancel', { type: 'CANCELLATION' }));

    expect(await rowOf('rc_cancel')).toMatchObject({
      status: 'active',
      cancelAtPeriodEnd: true,
      currentPeriodEnd: fromMillis(FEB_1),
    });
  });

  it('a billing issue moves the subscription to past due', async () => {
    await orThrow(deliver('rc_billing'));

    await orThrow(deliver('rc_billing', { type: 'BILLING_ISSUE' }));

    expect(await rowOf('rc_billing')).toMatchObject({ status: 'past_due' });
  });

  it('a purchase that never expires gets a period end about 100 years out', async () => {
    await orThrow(deliver('rc_lifetime', { type: 'NON_RENEWING_PURCHASE', expiration_at_ms: null }));

    expect(await rowOf('rc_lifetime')).toMatchObject({
      status: 'active',
      currentPeriodStart: fromMillis(JAN_1),
      currentPeriodEnd: fromMillis(JAN_1 + 100 * 365 * 24 * 60 * 60 * 1000),
    });
  });

  it('an event with no transaction ids is keyed by user and product, so repeats converge to one row', async () => {
    const event = {
      type: 'INITIAL_PURCHASE',
      app_user_id: userId,
      product_id: 'pro_yearly',
      period_type: 'NORMAL',
      purchased_at_ms: JAN_1,
      expiration_at_ms: FEB_1,
    };

    await orThrow(projectRevenueCatEvent({ writes, event, customer: { id: customerId, userId }, planId }));
    await orThrow(projectRevenueCatEvent({ writes, event, customer: { id: customerId, userId }, planId }));

    const rows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.providerSubscriptionId, `${userId}:pro_yearly`));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'active', currentPeriodEnd: fromMillis(FEB_1) });
  });

  it('an event that is not a subscription change is not handled and writes nothing', async () => {
    const before = await countEvents(db);

    const result = await deliver('rc_ping', { type: 'TEST' });

    expect(result).toEqual({ handled: false });
    expect(await countEvents(db)).toBe(before);
  });
});


describe('preset failure types', () => {
  it('preserves exactly the sync command failures at every webhook boundary, next to what the event cannot map', () => {
    type Unmappable =
      | FailureOf<typeof UnknownProviderCustomer>
      | FailureOf<typeof SubscriptionWithoutItems>
      | FailureOf<typeof UnknownSubscriptionStatus>;
    expectTypeOf<FailureOf<typeof projectStripeSubscription>>().toEqualTypeOf<
      FailureOf<CoreWrites['syncSubscription']> | Unmappable
    >();
    expectTypeOf<FailureOf<SubscriptionBilling['handleWebhook']>>().toEqualTypeOf<
      | FailureOf<CoreWrites['syncSubscription']>
      | Unmappable
      | FailureOf<typeof InvalidWebhookSignature>
      | FailureOf<typeof PriceNotConfigured>
    >();
    expectTypeOf<FailureOf<typeof projectRevenueCatEvent>>().toEqualTypeOf<FailureOf<CoreWrites['syncSubscription']>>();
  });
});
