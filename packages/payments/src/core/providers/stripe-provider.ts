import Stripe from 'stripe';

import type { IdGenerationFailure } from '@arki/contracts';
import type { FailureOf, Result, SchemaFailure } from '@arki/failure';
import type { MoneyFailure } from '@arki/money';
import { z } from '@arki/contracts';
import { fromUnix, now } from '@arki/date';
import { invariant, isFailure } from '@arki/failure';
import { getLogger } from '@arki/log';
import {
  AmountOutOfRange,
  Currency,
  Money,
  NumericRangeError,
  ProviderAmount,
  ProviderAmountError,
  sum,
  UnknownCurrencyError,
} from '@arki/money';
import { fromStripeAmount, toStripeAmount } from '@arki/money/stripe';
import { is, parse } from '@arki/schema';

import type { RefundId } from '../../refunds/primitives.js';
import type {
  BillingInterval,
  Customer,
  CustomerId,
  Payment,
  PaymentId,
  PaymentMethodInfo,
  PaymentStatus,
  Plan,
  PlanId,
  PlanTier,
  Subscription,
  SubscriptionId,
  SubscriptionPreview,
  WebhookValidationResult,
} from '../types.js';
import type { UserId } from '../user-id.js';
import type { PaymentProviderConfig, ProviderRefundResult } from './base-provider.js';
import type { CardDeclined, IdempotencyConflict } from './provider-error.js';
import { PaymentsConfigurationInvalid } from '../failures.js';
import { holdsLoneSurrogate, MAX_BATCH_ITEMS, pgJsonRecordSchema, pgTextSchema } from '../pg-values.js';
import { createCustomerId, createPaymentId, createPlanId, createSubscriptionId, planIdSchema } from '../primitives.js';
import { observePayments } from '../telemetry.js';
import { BasePaymentProvider } from './base-provider.js';
import {
  cardDeclinedOf,
  idempotencyConflictOf,
  InvalidWebhookSignature,
  mapStripeError,
  PaymentMethodRequired,
  PaymentProviderError,
  PlanPriceNotFlat,
  ReferenceNotFound,
  TaxAddressIncomplete,
} from './provider-error.js';
import { toPaymentCheckout } from './stripe-checkout.js';

export type { PaymentCheckout } from './stripe-checkout.js';
import { mapStripeEventType } from './stripe-event-types.js';

const logger = getLogger('arki:payments:stripe');

/**
 * The rows the provider reads to turn our ids into Stripe ids. A `PaymentRepository` fits.
 * Without it, the calls that take a customer, plan, subscription or payment id return
 * `PaymentsConfigurationInvalid` (`payments.configuration_invalid`, setting `references`) and send no request.
 * An id with no row, or a row with no Stripe id, is returned as `ReferenceNotFound` before any request.
 */
export type StripeReferenceReads = {
  findCustomerById(id: CustomerId): Promise<Customer | null>;
  findPlanById(id: PlanId): Promise<Plan | null>;
  findPaymentById(id: PaymentId): Promise<Payment | null>;
  findSubscriptionById(id: SubscriptionId): Promise<Subscription | null>;
};

export type StripeProviderOptions = {
  references?: StripeReferenceReads;
  /** Replaces Stripe's HTTP layer. Tests pass one that never leaves the process. */
  httpClient?: Stripe.HttpClient;
  /**
   * Retries of network failures and 5xx answers: a whole number, 0 or more. Stripe's default is 1.
   * Anything else is returned as `payments.configuration_invalid` when the provider is built.
   */
  maxNetworkRetries?: number;
};

/** A call that can decline a card and takes an idempotency key: both answers come back as failures. */
function declinedOrConflictOf(error: unknown) {
  return cardDeclinedOf(error) ?? idempotencyConflictOf(error);
}

/**
 * Stripe's units for an amount we send: `10.99 USD` is `1099`, `500 JPY` is `500`. Whether Stripe
 * can take an amount depends on Stripe's per-currency rules, which a caller cannot check from the
 * `Money` type, so an amount it cannot take is returned, with the `@arki/money` error as `cause`:
 * `ProviderAmount` for a negative amount, a custom currency, a currency Stripe has no rule for
 * (3 or 4 ISO decimals) or a fraction Stripe does not accept (`10.50 MGA`); `AmountOutOfRange` past 2^53 units.
 */
function stripeAmountOf(amount: Money) {
  try {
    return toStripeAmount(amount);
  } catch (error) {
    if (error instanceof ProviderAmountError) return ProviderAmount({ cause: error });
    if (error instanceof NumericRangeError) return AmountOutOfRange({ cause: error });
    throw error;
  }
}

/**
 * The currency a tax call names, read from the caller's code. A code outside ISO 4217 (a custom
 * currency such as `PTS`, or a typo such as `us`) has no Stripe rule, so it is returned as
 * `ProviderAmount` with an `UnknownCurrencyError` as `cause`, as `stripeAmountOf` does for a custom currency.
 */
function stripeCurrencyOf(code: string) {
  const upper = code.toUpperCase();
  const currency = Currency.parse(upper);
  return isFailure(currency) ? ProviderAmount({ cause: new UnknownCurrencyError(upper.slice(0, 32)) }) : currency;
}

/**
 * Our minor-unit column for an amount Stripe sent. Stripe can send more than a column holds: its zero-decimal
 * MGA unit is 100 of our minor units, and so a Stripe amount near 2^53 is past 2^53 - 1 minor units here. That
 * is returned as `AmountOutOfRange` (`money.out_of_range`), as `fromStripeAmount` returns one past 2^53 Stripe units.
 */
function minorColumnOf(amount: Money) {
  const units = amount.toMinorUnits();
  return typeof units === 'number' ? units : AmountOutOfRange();
}

/** An amount of ours that Stripe cannot take: what `stripeAmountOf` returns instead of units. */
type SendAmountFailure = Exclude<ReturnType<typeof stripeAmountOf>, number>;
/** An amount Stripe sent that is not a valid `Money`: what `fromStripeAmount` returns instead. */
type ReadAmountFailure = Exclude<ReturnType<typeof fromStripeAmount>, Money>;
type NotFound = FailureOf<typeof ReferenceNotFound>;
type NotFlat = FailureOf<typeof PlanPriceNotFlat>;
/** The provider was built without `references`, which the call needs (`payments.configuration_invalid`). */
type NotConfigured = FailureOf<typeof PaymentsConfigurationInvalid>;
type Declined = FailureOf<typeof CardDeclined>;
type Conflict = FailureOf<typeof IdempotencyConflict>;

/**
 * The caller's `metadata`, checked before any request: it is sent to Stripe as JSON text and kept on the
 * row we return, so a value `JSON.stringify` or a jsonb column cannot take (a `bigint` anywhere, U+0000 in
 * a key or a string) is returned as `InvalidInput` (`schema.invalid_input`).
 */
function checkMetadata(metadata: Record<string, unknown> | undefined) {
  return parse(pgJsonRecordSchema.optional(), metadata);
}

/** Text Stripe's form encoder can take: a lone surrogate (such as U+D800 alone) makes it throw a raw `URIError`. */
const stripeTextsSchema = z.record(
  z.string(),
  z
    .string()
    .refine(value => !holdsLoneSurrogate(value), 'Text cannot contain a lone surrogate (such as U+D800 alone)')
    .optional(),
);

/**
 * The caller's text parameters, checked before any request: one Stripe cannot take (a lone surrogate)
 * is returned as `InvalidInput` (`schema.invalid_input`), the key naming the parameter.
 */
function checkStripeTexts(texts: Record<string, string | undefined>) {
  return parse(stripeTextsSchema, texts);
}

/** Text Stripe's form encoder can take, as one schema: no lone surrogate. */
const stripeTextSchema = z
  .string()
  .refine(value => !holdsLoneSurrogate(value), 'Text cannot contain a lone surrogate (such as U+D800 alone)');

/**
 * The lists and limits of a one-time Checkout Session, checked before any request against Stripe's
 * documented limits: 1 to 100 line items, 1 to 5 shipping options, allowed countries of two capital
 * letters, and metadata of at most 50 keys of 40 characters with values of 500.
 */
const paymentCheckoutListsSchema = z.object({
  lineItems: z.array(z.unknown()).min(1).max(100),
  options: z.array(z.unknown()).min(1).max(5).optional(),
  allowedCountries: z
    .array(z.string().regex(/^[A-Z]{2}$/, 'must be an ISO 3166-1 alpha-2 code such as RO'))
    .min(1)
    .max(300)
    .optional(),
  taxBehavior: z.enum(['inclusive', 'exclusive']).optional(),
  metadata: z
    .record(stripeTextSchema.max(40), stripeTextSchema.max(500))
    .refine(metadata => Object.keys(metadata).length <= 50, 'Stripe takes at most 50 metadata keys')
    .optional(),
});

/** Every free-text field of a one-time Checkout Session, keyed by its path, for `checkStripeTexts`. */
function paymentCheckoutTextsOf(params: {
  lineItems: { name: string; description?: string; imageUrl?: string; taxCode?: string }[];
  successUrl: string;
  cancelUrl: string;
  shipping?: { options: { name: string; taxCode?: string }[] };
  providerCustomerId?: string;
  customerEmail?: string;
  clientReferenceId?: string;
  locale?: string;
}) {
  const texts: Record<string, string | undefined> = {
    successUrl: params.successUrl,
    cancelUrl: params.cancelUrl,
    providerCustomerId: params.providerCustomerId,
    customerEmail: params.customerEmail,
    clientReferenceId: params.clientReferenceId,
    locale: params.locale,
  };
  for (const [index, item] of params.lineItems.entries()) {
    texts[`lineItems.${index}.name`] = item.name;
    texts[`lineItems.${index}.description`] = item.description;
    texts[`lineItems.${index}.imageUrl`] = item.imageUrl;
    texts[`lineItems.${index}.taxCode`] = item.taxCode;
  }
  for (const [index, option] of (params.shipping?.options ?? []).entries()) {
    texts[`shipping.options.${index}.name`] = option.name;
    texts[`shipping.options.${index}.taxCode`] = option.taxCode;
  }
  return texts;
}

/**
 * The precondition of one Checkout Session: every amount is in the currency of the first line item
 * (Stripe charges one currency per session). Another currency throws an invariant failure.
 */
function sameCurrency(amount: Money, currency: Currency): Money {
  invariant(
    amount.currency.code === currency.code,
    () => `[@arki/payments] every checkout amount must be in ${currency.code}, the currency of the first line item`,
  );
  return amount;
}

/** The proration choices Stripe takes; any other text is returned as `InvalidInput` before any request. */
const prorationBehaviorSchema = z.enum(['create_prorations', 'none', 'always_invoice']).optional();

/** The lists of a tax call: at most `MAX_BATCH_ITEMS` (1,000) line items and as many tax ids; more is `InvalidInput`. */
const taxListsSchema = z.object({
  lineItems: z.array(z.unknown()).max(MAX_BATCH_ITEMS),
  taxIds: z.array(z.unknown()).max(MAX_BATCH_ITEMS).optional(),
});

/** Every free-text field of a tax call (references, tax codes, address, tax ids), keyed by its path, for `checkStripeTexts`. */
function taxTextsOf(params: {
  reference?: string;
  originalTransactionId?: string;
  lineItems: { reference: string; taxCode?: string }[];
  customerDetails?: TaxCustomerDetails;
}) {
  const texts: Record<string, string | undefined> = {
    reference: params.reference,
    originalTransactionId: params.originalTransactionId,
  };
  for (const [index, item] of params.lineItems.entries()) {
    texts[`lineItems.${index}.reference`] = item.reference;
    texts[`lineItems.${index}.taxCode`] = item.taxCode;
  }
  const details = params.customerDetails;
  for (const [field, value] of Object.entries(details?.address ?? {})) texts[`address.${field}`] = value;
  for (const [index, taxId] of (details?.taxIds ?? []).entries()) {
    texts[`taxIds.${index}.type`] = taxId.type;
    texts[`taxIds.${index}.value`] = taxId.value;
  }
  return texts;
}

/**
 * An idempotency key Stripe receives unchanged in the `Idempotency-Key` header: 1 to 255 printable
 * ASCII characters (Stripe's length limit). A header cannot carry a control character, a line break
 * or a character past U+00FF, and fetch trims outer spaces.
 */
const idempotencyKeySchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[\u{21}-\u{7E}](?:[\u{20}-\u{7E}]*[\u{21}-\u{7E}])?$/u, 'must be printable ASCII with no outer spaces');

/**
 * The request options for the caller's idempotency key, checked before any request: a key a header
 * cannot carry is returned as `InvalidInput` (`schema.invalid_input`) instead of failing inside
 * Stripe's HTTP client, where it would look like a retryable outage.
 */
function requestOptionsOf(idempotencyKey: string | undefined) {
  if (idempotencyKey === undefined) return;
  const key = parse(idempotencyKeySchema, idempotencyKey);
  if (isFailure(key)) return key;
  return { idempotencyKey: key };
}

/**
 * The precondition of a count of days or intervals we send to Stripe and keep on a row: a whole number
 * from 1 to `max`. Anything else throws an invariant failure before any request.
 */
function assertWholeCount(value: number | undefined, name: string, max: number): void {
  invariant(
    value === undefined || (Number.isSafeInteger(value) && value >= 1 && value <= max),
    () => `[@arki/payments] ${name} must be a whole number from 1 to ${max}`,
  );
}

/**
 * The preconditions of tax line items that the types cannot state: a `quantity`, when given, is a
 * whole number of 1 or more (Stripe takes no other). Anything else throws an invariant failure
 * before any request, where it used to throw a raw `RoundingNecessaryError` or `NumericRangeError`.
 */
function assertQuantities(lineItems: { quantity?: number }[]): void {
  for (const item of lineItems) {
    invariant(
      item.quantity === undefined || (Number.isSafeInteger(item.quantity) && item.quantity >= 1),
      '[@arki/payments] a tax line item quantity must be a whole number of 1 or more',
    );
  }
}

/**
 * A line item's amount times its quantity, in the call's `currency`. A line item in another currency
 * breaks the call's precondition (one calculation has one currency): it throws an invariant failure.
 */
function lineTotal(item: { amount: Money; quantity?: number }, currency: Currency): Money {
  invariant(
    item.amount.currency.code === currency.code,
    () => `[@arki/payments] every tax line item must be in ${currency.code}, the currency of the call`,
  );
  return item.amount.times(item.quantity ?? 1);
}

/** Metadata Stripe accepts: strings only. Objects become JSON, null and undefined are left out. Run `checkMetadata` on caller metadata first. */
function toStripeMetadata(metadata: Record<string, unknown> | undefined): Stripe.MetadataParam | undefined {
  if (!metadata) return undefined;
  const out: Stripe.MetadataParam = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (value === null || value === undefined) continue;
    out[key] =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
          ? String(value)
          : JSON.stringify(value);
  }
  return out;
}

type TaxCustomerDetails = {
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  };
  taxIds?: {
    type: string;
    value: string;
  }[];
};

/** What `createTaxTransaction` takes. */
type TaxTransactionParams = {
  reference: string;
  type: 'sale' | 'refund';
  /** Every line item is in `currency`. A refund with no line items reverses the whole original transaction. */
  lineItems: {
    amount: Money;
    quantity?: number;
    reference: string;
    taxCode?: string;
  }[];
  currency: string;
  customerId?: CustomerId;
  /** The Stripe tax transaction a `refund` reverses (the `id` `createTaxTransaction` returned for the sale). */
  originalTransactionId?: string;
  customerDetails?: TaxCustomerDetails;
};

/**
 * The Stripe tax calculation params for line items in one currency. Shared by quotes and recorded transactions.
 * Returns `ProviderAmount` for a currency outside ISO 4217, `TaxAddressIncomplete` for an address with no
 * country (the package's `customerDetails` input schema allows one) and the money failure of a line amount
 * Stripe cannot take. A line item in another currency than `currency` breaks a precondition and throws
 * an invariant failure (`lineTotal`); quantities were checked at the public door (`assertQuantities`).
 */
function toTaxCalculationParams(params: {
  currency: string;
  lineItems: { amount: Money; quantity?: number; reference: string; taxCode?: string }[];
  customerDetails?: TaxCustomerDetails;
}) {
  const currency = stripeCurrencyOf(params.currency);
  if (isFailure(currency)) return currency;
  const address = params.customerDetails?.address;
  if (address && !address.country) return TaxAddressIncomplete();

  const lineItems: Stripe.Tax.CalculationCreateParams.LineItem[] = [];
  for (const item of params.lineItems) {
    // A whole quantity times an amount is exact
    const amount = stripeAmountOf(lineTotal(item, currency));
    if (isFailure(amount)) return amount;
    lineItems.push({
      amount,
      quantity: item.quantity,
      reference: item.reference,
      tax_code: item.taxCode || 'txcd_10000000', // General tax code
    });
  }

  const request: Stripe.Tax.CalculationCreateParams = {
    currency: params.currency.toLowerCase(),
    line_items: lineItems,
    customer_details: params.customerDetails
      ? {
          address:
            address && address.country
              ? {
                  line1: address.line1,
                  line2: address.line2,
                  city: address.city,
                  state: address.state,
                  postal_code: address.postalCode,
                  country: address.country,
                }
              : undefined,
          address_source: 'billing' as const,
          tax_ids: params.customerDetails.taxIds?.map(taxId => ({
            type: taxId.type,
            value: taxId.value,
          })),
        }
      : undefined,
    expand: ['line_items.data.tax_breakdown'],
  };
  return request;
}

export class StripeProvider extends BasePaymentProvider {
  readonly providerType = 'stripe' as const;
  private stripe: Stripe;
  private readonly references: StripeReferenceReads | undefined;

  // Declare provider features supported by Stripe
  readonly features = {
    customerPortal: true,
    automatedInvoicing: true,
    automatedDunning: true,
    taxCalculation: true,
    taxCompliance: true,
    // Stripe Tax has no report endpoint: reports are built from our own tables (`src/tax/reporting.ts`)
    taxReporting: false,
  };

  /**
   * Build a Stripe provider with `StripeProvider.create`. The constructor is private so that a bad
   * setting is a returned failure, not a throw.
   */
  private constructor(config: PaymentProviderConfig, options: StripeProviderOptions) {
    super(config);
    this.references = options.references;
    this.stripe = new Stripe(config.apiKey, {
      apiVersion: '2026-12-16.endive',
      typescript: true,
      httpClient: options.httpClient,
      maxNetworkRetries: options.maxNetworkRetries,
    });
  }

  /**
   * A Stripe provider for `config`. Returns `PaymentsConfigurationInvalid` (`payments.configuration_invalid`) when
   * `config.apiKey` is empty (the Stripe client throws on one) or `options.maxNetworkRetries` is not a whole
   * number of retries, 0 or more.
   */
  static create(
    config: PaymentProviderConfig,
    options: StripeProviderOptions = {},
  ): StripeProvider | FailureOf<typeof PaymentsConfigurationInvalid> {
    if (config.apiKey.length === 0) {
      return PaymentsConfigurationInvalid({ setting: 'apiKey', problem: 'a Stripe secret key, not empty' });
    }
    const retries = options.maxNetworkRetries;
    if (retries !== undefined && !(Number.isSafeInteger(retries) && retries >= 0)) {
      return PaymentsConfigurationInvalid({
        setting: 'maxNetworkRetries',
        problem: 'a whole number of retries, 0 or more',
      });
    }
    return new StripeProvider(config, options);
  }

  /**
   * Runs one Stripe request in a `payments.<operation>` span, where `operation` names the Stripe
   * resource and method (`stripe.payment_intents.create`). `answer` turns the errors the call expects
   * (a declined card, a reused idempotency key) into returned failures, which the span records as
   * `failure.code`; any other Stripe error is thrown as a `PaymentProviderError`.
   */
  private async call<T, Answer = never>(
    operation: string,
    request: () => Promise<T>,
    answer?: (error: unknown) => Answer | undefined,
  ): Promise<T | Answer> {
    return observePayments(operation, { 'payments.provider': 'stripe' }, async () => {
      try {
        return await request();
      } catch (error) {
        const expected = answer?.(error);
        if (expected !== undefined) return expected;
        // Stripe's form encoder throws a raw URIError for a lone surrogate (such as U+D800 alone) in a
        // text parameter: caller input Stripe cannot take, thrown as the documented bad-input error
        if (error instanceof URIError) {
          throw new PaymentProviderError(
            'invalid_request',
            'A text parameter holds a lone surrogate (such as U+D800 alone), which Stripe cannot take',
            { cause: error },
          );
        }
        throw mapStripeError(error);
      }
    });
  }

  /** `references`, or `PaymentsConfigurationInvalid` when the provider was built without it: the call then sends no request. */
  private requireReferences(): StripeReferenceReads | NotConfigured {
    return (
      this.references ??
      PaymentsConfigurationInvalid({
        setting: 'references',
        problem: 'a repository that turns customer, plan, subscription and payment ids into Stripe ids',
      })
    );
  }

  /*
   * The ref helpers and the `get*` reads answer an id no row can hold (U+0000) as missing, without
   * asking `references`: a lookup by it would fail in Postgres with a raw 22021.
   */
  private async customerRef(customerId: CustomerId) {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const customer = is(customerId, pgTextSchema) ? await references.findCustomerById(customerId) : null;
    return customer ?? ReferenceNotFound({ kind: 'customer', id: customerId, missing: 'row' });
  }

  private async planRef(planId: PlanId) {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const plan = is(planId, pgTextSchema) ? await references.findPlanById(planId) : null;
    return plan ?? ReferenceNotFound({ kind: 'plan', id: planId, missing: 'row' });
  }

  /** The plan's Stripe price id, from `metadata.stripePriceId`. */
  private priceIdOf(plan: Plan) {
    const priceId = plan.metadata?.stripePriceId;
    if (typeof priceId !== 'string' || priceId === '') {
      return ReferenceNotFound({ kind: 'plan', id: plan.id, missing: 'provider_id' });
    }
    return priceId;
  }

  private async priceRef(planId: PlanId) {
    const plan = await this.planRef(planId);
    if (isFailure(plan)) return plan;
    return this.priceIdOf(plan);
  }

  private async paymentRef(paymentId: PaymentId) {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const payment = is(paymentId, pgTextSchema) ? await references.findPaymentById(paymentId) : null;
    return payment ?? ReferenceNotFound({ kind: 'payment', id: paymentId, missing: 'row' });
  }

  private async subscriptionRef(subscriptionId: SubscriptionId) {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const subscription = is(subscriptionId, pgTextSchema)
      ? await references.findSubscriptionById(subscriptionId)
      : null;
    return subscription ?? ReferenceNotFound({ kind: 'subscription', id: subscriptionId, missing: 'row' });
  }

  /** Our subscription shape from Stripe's. `base` carries what Stripe does not know: our ids. */
  private toSubscription(
    stripeSubscription: Stripe.Subscription,
    base: Pick<Subscription, 'id' | 'userId' | 'planId' | 'customerId' | 'metadata' | 'createdAt'>,
  ): Subscription {
    // Since Stripe's 2025 API the billing period belongs to the items, not the subscription
    const item = stripeSubscription.items.data[0];
    if (!item) {
      throw new PaymentProviderError('unknown', `Stripe subscription ${stripeSubscription.id} has no items`);
    }
    return {
      id: base.id,
      userId: base.userId,
      planId: base.planId,
      customerId: base.customerId,
      providerSubscriptionId: stripeSubscription.id,
      // A paused subscription keeps Stripe status `active`; `pause_collection` is what marks it
      status: stripeSubscription.pause_collection ? 'paused' : this.mapSubscriptionStatus(stripeSubscription.status),
      currentPeriodStart: fromUnix(item.current_period_start),
      currentPeriodEnd: fromUnix(item.current_period_end),
      trialStart: stripeSubscription.trial_start === null ? null : fromUnix(stripeSubscription.trial_start),
      trialEnd: stripeSubscription.trial_end === null ? null : fromUnix(stripeSubscription.trial_end),
      canceledAt: stripeSubscription.canceled_at === null ? null : fromUnix(stripeSubscription.canceled_at),
      cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,
      metadata: base.metadata,
      createdAt: base.createdAt,
      updatedAt: now(),
    };
  }

  /** A Stripe customer for the user, and the customer row to store. `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request. */
  async createCustomer(params: {
    userId: UserId;
    email: string;
    name?: string;
    metadata?: Record<string, unknown>;
  }): Promise<Customer | IdGenerationFailure | SchemaFailure> {
    const texts = checkStripeTexts({ userId: params.userId, email: params.email, name: params.name });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const customerId = createCustomerId();
    if (isFailure(customerId)) return customerId;

    const stripeCustomer = await this.call('stripe.customers.create', () =>
      this.stripe.customers.create({
        email: params.email,
        name: params.name,
        metadata: toStripeMetadata({ ...params.metadata, userId: params.userId }),
      }),
    );

    return {
      id: customerId,
      userId: params.userId,
      providerCustomerId: stripeCustomer.id,
      provider: 'stripe',
      email: params.email,
      name: params.name ?? null,
      defaultPaymentMethodId: null,
      metadata: params.metadata ?? null,
      createdAt: fromUnix(stripeCustomer.created),
      updatedAt: now(),
    };
  }

  /** Our customer row, refreshed with what Stripe holds now. */
  private toCustomer(row: Customer, stripeCustomer: Stripe.Customer): Customer {
    const defaultPaymentMethod = stripeCustomer.invoice_settings.default_payment_method;
    return {
      ...row,
      email: stripeCustomer.email ?? row.email,
      name: stripeCustomer.name ?? null,
      defaultPaymentMethodId:
        typeof defaultPaymentMethod === 'string' ? defaultPaymentMethod : (defaultPaymentMethod?.id ?? null),
      updatedAt: now(),
    };
  }

  async getCustomer(customerId: CustomerId): Promise<Result<Customer | null, NotConfigured>> {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const row = is(customerId, pgTextSchema) ? await references.findCustomerById(customerId) : null;
    if (!row) return null;

    const stripeCustomer = await this.call('stripe.customers.retrieve', () =>
      this.stripe.customers.retrieve(row.providerCustomerId),
    );
    // Stripe answers a deleted customer with a stub: the customer is gone
    if (stripeCustomer.deleted === true) return null;
    return this.toCustomer(row, stripeCustomer);
  }

  /** The customer after Stripe applied the change. `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request. */
  async updateCustomer(
    customerId: CustomerId,
    params: { email?: string; name?: string; metadata?: Record<string, unknown> },
  ): Promise<Result<Customer, NotFound | NotConfigured | SchemaFailure>> {
    const texts = checkStripeTexts({ email: params.email, name: params.name });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const row = await this.customerRef(customerId);
    if (isFailure(row)) return row;

    const stripeCustomer = await this.call('stripe.customers.update', () =>
      this.stripe.customers.update(row.providerCustomerId, {
        email: params.email,
        name: params.name,
        metadata: toStripeMetadata(params.metadata),
      }),
    );

    const updated = this.toCustomer(row, stripeCustomer);
    return params.metadata === undefined ? updated : { ...updated, metadata: { ...row.metadata, ...params.metadata } };
  }

  async deleteCustomer(customerId: CustomerId) {
    const row = await this.customerRef(customerId);
    if (isFailure(row)) return row;
    await this.call('stripe.customers.delete', () => this.stripe.customers.del(row.providerCustomerId));
    return;
  }

  /** Our plan row, refreshed with the price and product Stripe holds now. */
  private toPlan(row: Plan, price: Stripe.Price, productName?: string) {
    // The price is Stripe's answer, not ours: a tiered, metered or one-time price is outside data
    if (price.unit_amount === null || !price.recurring) return PlanPriceNotFlat({ priceId: price.id });
    const amount = fromStripeAmount(price.unit_amount, price.currency);
    if (isFailure(amount)) return amount;
    const priceMinor = minorColumnOf(amount);
    if (isFailure(priceMinor)) return priceMinor;
    return {
      ...row,
      name: productName ?? row.name,
      priceMinor,
      currency: amount.currency.code,
      interval: this.mapStripeIntervalToBilling(price.recurring.interval),
      intervalCount: price.recurring.interval_count,
      isActive: price.active,
      updatedAt: now(),
    };
  }

  private productIdOf(price: Stripe.Price): string {
    return typeof price.product === 'string' ? price.product : price.product.id;
  }

  /** The product's name when the price was fetched with `expand: ['product']` and the product still exists. */
  private expandedProductName(price: Stripe.Price): string | undefined {
    const product = price.product;
    if (typeof product === 'string' || product.deleted === true) return undefined;
    return product.name;
  }

  /**
   * A Stripe product and recurring price for the plan, and the plan row to store. `intervalCount` and
   * `trialPeriodDays`, when given, are whole numbers from 1 to 365 (a precondition: anything else throws
   * an invariant failure before any request). `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request.
   */
  async createPlan(params: {
    name: string;
    description?: string;
    tier: PlanTier;
    /** What the plan includes, shown to customers. */
    features?: string[];
    amount: Money;
    interval: BillingInterval;
    intervalCount?: number;
    trialPeriodDays?: number;
    metadata?: Record<string, unknown>;
  }): Promise<Result<Plan, IdGenerationFailure | SendAmountFailure | SchemaFailure>> {
    assertWholeCount(params.intervalCount, 'intervalCount', 365);
    assertWholeCount(params.trialPeriodDays, 'trialPeriodDays', 365);
    const texts = checkStripeTexts({ name: params.name, description: params.description });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const planId = createPlanId();
    if (isFailure(planId)) return planId;
    // Before any request: a price Stripe cannot take must not leave a product behind
    const unitAmount = stripeAmountOf(params.amount);
    if (isFailure(unitAmount)) return unitAmount;
    // Our row holds the price in minor units: past 2^53 - 1 of them (an MGA unit at Stripe is 100) has no row
    const priceMinor = minorColumnOf(params.amount);
    if (isFailure(priceMinor)) return priceMinor;
    const stripeProduct = await this.call('stripe.products.create', () =>
      this.stripe.products.create({
        name: params.name,
        description: params.description,
        metadata: toStripeMetadata(params.metadata),
      }),
    );

    const stripePrice = await this.call('stripe.prices.create', () =>
      this.stripe.prices.create({
        product: stripeProduct.id,
        unit_amount: unitAmount,
        currency: params.amount.currency.code.toLowerCase(),
        recurring: {
          interval: this.mapBillingIntervalToStripe(params.interval),
          interval_count: params.intervalCount || 1,
        },
        // `planId` lets `listPlans` find our row from a Stripe price
        metadata: toStripeMetadata({ ...params.metadata, planId }),
      }),
    ).catch(async (error: unknown) => {
      // A product with no price is no plan: delete it, then throw the price error as before
      await this.deleteOrphanProduct(stripeProduct.id);
      throw error;
    });

    const plan: Plan = {
      id: planId,
      name: params.name,
      description: params.description ?? null,
      tier: params.tier,
      priceMinor,
      currency: params.amount.currency.code,
      interval: params.interval,
      intervalCount: params.intervalCount || 1,
      features: params.features ?? [],
      isActive: true,
      trialPeriodDays: params.trialPeriodDays ?? null,
      metadata: { stripeProductId: stripeProduct.id, stripePriceId: stripePrice.id, ...params.metadata },
      createdAt: now(),
      updatedAt: now(),
    };
    return plan;
  }

  /**
   * Deletes a product `createPlan` made whose price Stripe refused. A failed delete is logged at WARN
   * with the product id, and the caller still gets the price error `createPlan` throws.
   */
  private async deleteOrphanProduct(productId: string) {
    try {
      await this.call('stripe.products.del', () => this.stripe.products.del(productId));
    } catch (error) {
      logger.warn('Stripe product {productId} has no price and could not be deleted: {error}', {
        productId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** `null` when the plan has no row; `ReferenceNotFound` when its row has no Stripe price. */
  async getPlan(planId: PlanId): Promise<Result<Plan | null, NotFound | NotFlat | ReadAmountFailure | NotConfigured>> {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const row = is(planId, pgTextSchema) ? await references.findPlanById(planId) : null;
    if (!row) return null;
    const priceId = this.priceIdOf(row);
    if (isFailure(priceId)) return priceId;

    const price = await this.call('stripe.prices.retrieve', () =>
      this.stripe.prices.retrieve(priceId, { expand: ['product'] }),
    );
    return this.toPlan(row, price, this.expandedProductName(price));
  }

  /** The plan after Stripe applied the new name or metadata. `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request. */
  async updatePlan(
    planId: PlanId,
    params: { name?: string; metadata?: Record<string, unknown> },
  ): Promise<Result<Plan, NotFound | NotFlat | ReadAmountFailure | NotConfigured | SchemaFailure>> {
    const texts = checkStripeTexts({ name: params.name });
    if (isFailure(texts)) return texts;
    const checked = checkMetadata(params.metadata);
    if (isFailure(checked)) return checked;
    const row = await this.planRef(planId);
    if (isFailure(row)) return row;
    const priceId = this.priceIdOf(row);
    if (isFailure(priceId)) return priceId;
    const metadata = toStripeMetadata(params.metadata);

    const price =
      metadata === undefined
        ? await this.call('stripe.prices.retrieve', () => this.stripe.prices.retrieve(priceId))
        : await this.call('stripe.prices.update', () => this.stripe.prices.update(priceId, { metadata }));
    let name = row.name;
    if (params.name !== undefined || metadata !== undefined) {
      const product = await this.call('stripe.products.update', () =>
        this.stripe.products.update(this.productIdOf(price), { name: params.name, metadata }),
      );
      name = product.name;
    }

    const refreshed = this.toPlan(row, price, name);
    if (isFailure(refreshed)) return refreshed;
    return params.metadata === undefined
      ? refreshed
      : { ...refreshed, metadata: { ...row.metadata, ...params.metadata } };
  }

  /** Stripe prices cannot be deleted, so a deleted plan is archived: the price and its product stop being sold. */
  async deletePlan(planId: PlanId) {
    const priceId = await this.priceRef(planId);
    if (isFailure(priceId)) return priceId;

    const price = await this.call('stripe.prices.update', () => this.stripe.prices.update(priceId, { active: false }));
    await this.call('stripe.products.update', () =>
      this.stripe.products.update(this.productIdOf(price), { active: false }),
    );
    return;
  }

  /**
   * The active plans Stripe sells that this package created: prices carrying our `planId` in their
   * metadata, whose row still exists. Prices made in the Stripe dashboard have no row here and are left out.
   */
  async listPlans(): Promise<Result<Plan[], NotFlat | ReadAmountFailure | NotConfigured>> {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const prices = await this.call('stripe.prices.list', () =>
      this.stripe.prices
        .list({ active: true, type: 'recurring', expand: ['data.product'], limit: 100 })
        .autoPagingToArray({ limit: 10_000 }),
    );

    const plans: Plan[] = [];
    for (const price of prices) {
      const parsed = planIdSchema.safeParse(price.metadata.planId);
      if (!parsed.success || !is(parsed.data, pgTextSchema)) continue;
      const row = await references.findPlanById(parsed.data);
      if (!row) continue;
      const plan = this.toPlan(row, price, this.expandedProductName(price));
      if (isFailure(plan)) return plan;
      plans.push(plan);
    }
    return plans;
  }

  /**
   * A Stripe subscription to the plan's price. `trialPeriodDays`, when given, is a whole number from 1 to
   * 365 (a precondition: anything else throws an invariant failure before any request). `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request.
   */
  async createSubscription(params: {
    customerId: CustomerId;
    planId: PlanId;
    paymentMethodId?: string;
    trialPeriodDays?: number;
    metadata?: Record<string, unknown>;
    idempotencyKey?: string;
  }) {
    assertWholeCount(params.trialPeriodDays, 'trialPeriodDays', 365);
    const texts = checkStripeTexts({ paymentMethodId: params.paymentMethodId });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const requestOptions = requestOptionsOf(params.idempotencyKey);
    if (isFailure(requestOptions)) return requestOptions;
    const customer = await this.customerRef(params.customerId);
    if (isFailure(customer)) return customer;
    const priceId = await this.priceRef(params.planId);
    if (isFailure(priceId)) return priceId;

    const subscriptionId = createSubscriptionId();
    if (isFailure(subscriptionId)) return subscriptionId;

    const stripeSubscription = await this.call(
      'stripe.subscriptions.create',
      () =>
        this.stripe.subscriptions.create(
          {
            customer: customer.providerCustomerId,
            items: [{ price: priceId }],
            default_payment_method: params.paymentMethodId,
            trial_period_days: params.trialPeriodDays,
            metadata: toStripeMetadata({
              ...params.metadata,
              userId: customer.userId,
              customerId: customer.id,
              planId: params.planId,
            }),
          },
          requestOptions,
        ),
      declinedOrConflictOf,
    );
    if (isFailure(stripeSubscription)) return stripeSubscription;

    return this.toSubscription(stripeSubscription, {
      id: subscriptionId,
      userId: customer.userId,
      planId: params.planId,
      customerId: customer.id,
      metadata: params.metadata ?? null,
      createdAt: fromUnix(stripeSubscription.created),
    });
  }

  async getSubscription(subscriptionId: SubscriptionId): Promise<Result<Subscription | null, NotConfigured>> {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const row = is(subscriptionId, pgTextSchema) ? await references.findSubscriptionById(subscriptionId) : null;
    if (!row) return null;

    const stripeSubscription = await this.call('stripe.subscriptions.retrieve', () =>
      this.stripe.subscriptions.retrieve(row.providerSubscriptionId),
    );
    return this.toSubscription(stripeSubscription, row);
  }

  /** The subscription after Stripe applied the change. `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request. */
  async updateSubscription(
    subscriptionId: SubscriptionId,
    params: {
      planId?: PlanId;
      paymentMethodId?: string;
      metadata?: Record<string, unknown>;
      cancelAtPeriodEnd?: boolean;
      prorationBehavior?: 'create_prorations' | 'none' | 'always_invoice';
      idempotencyKey?: string;
    },
  ) {
    const texts = checkStripeTexts({ paymentMethodId: params.paymentMethodId });
    if (isFailure(texts)) return texts;
    const proration = parse(prorationBehaviorSchema, params.prorationBehavior);
    if (isFailure(proration)) return proration;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const requestOptions = requestOptionsOf(params.idempotencyKey);
    if (isFailure(requestOptions)) return requestOptions;
    const current = await this.subscriptionRef(subscriptionId);
    if (isFailure(current)) return current;
    const priceId = params.planId === undefined ? undefined : await this.priceRef(params.planId);
    if (isFailure(priceId)) return priceId;

    const update: Stripe.SubscriptionUpdateParams = {
      default_payment_method: params.paymentMethodId,
      cancel_at_period_end: params.cancelAtPeriodEnd,
      metadata: toStripeMetadata(params.metadata),
    };

    if (priceId !== undefined) {
      // A price change replaces the price of the existing item: it needs the item's id
      const existing = await this.call('stripe.subscriptions.retrieve', () =>
        this.stripe.subscriptions.retrieve(current.providerSubscriptionId),
      );
      const item = existing.items.data[0];
      if (!item) {
        throw new PaymentProviderError('unknown', `Stripe subscription ${existing.id} has no items`);
      }
      update.items = [{ id: item.id, price: priceId }];
      update.proration_behavior = params.prorationBehavior;
    }

    const stripeSubscription = await this.call(
      'stripe.subscriptions.update',
      () => this.stripe.subscriptions.update(current.providerSubscriptionId, update, requestOptions),
      declinedOrConflictOf,
    );
    if (isFailure(stripeSubscription)) return stripeSubscription;

    return this.toSubscription(stripeSubscription, {
      id: current.id,
      userId: current.userId,
      planId: params.planId ?? current.planId,
      customerId: current.customerId,
      metadata: params.metadata === undefined ? current.metadata : { ...current.metadata, ...params.metadata },
      createdAt: current.createdAt,
    });
  }

  async cancelSubscription(
    subscriptionId: SubscriptionId,
    options: { immediately?: boolean; reason?: string; idempotencyKey?: string },
  ) {
    const texts = checkStripeTexts({ reason: options.reason });
    if (isFailure(texts)) return texts;
    const requestOptions = requestOptionsOf(options.idempotencyKey);
    if (isFailure(requestOptions)) return requestOptions;
    const current = await this.subscriptionRef(subscriptionId);
    if (isFailure(current)) return current;
    const cancellationDetails = options.reason === undefined ? undefined : { comment: options.reason };

    const stripeSubscription = await this.call(
      options.immediately ? 'stripe.subscriptions.cancel' : 'stripe.subscriptions.update',
      () =>
        options.immediately
          ? this.stripe.subscriptions.cancel(
              current.providerSubscriptionId,
              { cancellation_details: cancellationDetails },
              requestOptions,
            )
          : this.stripe.subscriptions.update(
              current.providerSubscriptionId,
              { cancel_at_period_end: true, cancellation_details: cancellationDetails },
              requestOptions,
            ),
      idempotencyConflictOf,
    );
    if (isFailure(stripeSubscription)) return stripeSubscription;

    return this.toSubscription(stripeSubscription, {
      id: current.id,
      userId: current.userId,
      planId: current.planId,
      customerId: current.customerId,
      metadata: current.metadata,
      createdAt: current.createdAt,
    });
  }

  /** Updates the Stripe subscription and returns our subscription row as Stripe now has it. */
  private async updateStripeSubscription(subscriptionId: SubscriptionId, update: Stripe.SubscriptionUpdateParams) {
    const current = await this.subscriptionRef(subscriptionId);
    if (isFailure(current)) return current;
    const stripeSubscription = await this.call('stripe.subscriptions.update', () =>
      this.stripe.subscriptions.update(current.providerSubscriptionId, update),
    );
    return this.toSubscription(stripeSubscription, current);
  }

  /** Undoes a cancellation that is set to happen at the end of the paid period. */
  async reactivateSubscription(subscriptionId: SubscriptionId) {
    return this.updateStripeSubscription(subscriptionId, { cancel_at_period_end: false });
  }

  /** Stops charging and keeps the subscription: invoices are voided until `resumeSubscription`. */
  async pauseSubscription(subscriptionId: SubscriptionId) {
    return this.updateStripeSubscription(subscriptionId, { pause_collection: { behavior: 'void' } });
  }

  async resumeSubscription(subscriptionId: SubscriptionId) {
    // An empty string clears `pause_collection` in Stripe's API
    return this.updateStripeSubscription(subscriptionId, { pause_collection: '' });
  }

  /**
   * What changing to `planId` would charge, from a Stripe upcoming-invoice preview (nothing is created).
   * `immediateTotal` is the net of the proration lines (a credit larger than the charge is zero),
   * `creditApplied` the unused time credited back, `nextInvoiceTotal` the lines of the new plan itself.
   */
  async previewSubscriptionChange(params: {
    subscriptionId: SubscriptionId;
    planId: PlanId;
    prorationBehavior?: 'create_prorations' | 'none' | 'always_invoice';
  }): Promise<Result<SubscriptionPreview, NotFound | ReadAmountFailure | NotConfigured | SchemaFailure>> {
    const proration = parse(prorationBehaviorSchema, params.prorationBehavior);
    if (isFailure(proration)) return proration;
    const current = await this.subscriptionRef(params.subscriptionId);
    if (isFailure(current)) return current;
    const priceId = await this.priceRef(params.planId);
    if (isFailure(priceId)) return priceId;
    const customer = await this.customerRef(current.customerId);
    if (isFailure(customer)) return customer;

    const existing = await this.call('stripe.subscriptions.retrieve', () =>
      this.stripe.subscriptions.retrieve(current.providerSubscriptionId),
    );
    const item = existing.items.data[0];
    if (!item) throw new PaymentProviderError('unknown', `Stripe subscription ${existing.id} has no items`);

    const invoice = await this.call('stripe.invoices.create_preview', () =>
      this.stripe.invoices.createPreview({
        customer: customer.providerCustomerId,
        subscription: existing.id,
        subscription_details: {
          items: [{ id: item.id, price: priceId }],
          proration_behavior: params.prorationBehavior,
        },
      }),
    );

    // The invoice's currency is Stripe's answer: one money refuses is a returned failure, not a throw
    const currency = Currency.parse(invoice.currency.toUpperCase());
    if (isFailure(currency)) return currency;
    // The preview carries the first page of lines (10 by default); the rest are read by the preview's id
    const lines = invoice.lines.has_more
      ? await this.call('stripe.invoices.list_line_items', async () => {
          const all: Stripe.InvoiceLineItem[] = [];
          for await (const line of this.stripe.invoices.listLineItems(invoice.id, { limit: 100 })) all.push(line);
          return all;
        })
      : invoice.lines.data;
    let charged = Money.zero(currency);
    let credited = Money.zero(currency);
    let next = Money.zero(currency);
    for (const line of lines) {
      const amount = fromStripeAmount(line.amount, currency);
      if (isFailure(amount)) return amount;
      const proration = line.parent?.subscription_item_details?.proration ?? false;
      if (!proration) {
        next = next.plus(amount);
      } else if (amount.isNegative()) {
        credited = credited.plus(amount.abs());
      } else {
        charged = charged.plus(amount);
      }
    }
    const net = charged.minus(credited);

    const preview: SubscriptionPreview = {
      planId: params.planId,
      proration: {
        immediateTotal: (net.isNegative() ? Money.zero(currency) : net).toJSON(),
        nextInvoiceTotal: next.toJSON(),
        creditApplied: credited.toJSON(),
      },
      trialEnd: existing.trial_end === null ? undefined : fromUnix(existing.trial_end),
      nextBillingDate: fromUnix(item.current_period_end),
    };
    return preview;
  }

  /** Our payment from a Stripe payment intent fetched with `expand: ['payment_method', 'latest_charge']`. */
  private toPayment(
    intent: Stripe.PaymentIntent,
    base: Pick<
      Payment,
      'id' | 'userId' | 'customerId' | 'subscriptionId' | 'metadata' | 'disputeId' | 'disputeStatus' | 'createdAt'
    >,
  ): Payment | ReadAmountFailure {
    const amount = fromStripeAmount(intent.amount, intent.currency);
    if (isFailure(amount)) return amount;
    const amountMinor = minorColumnOf(amount);
    if (isFailure(amountMinor)) return amountMinor;
    const paymentMethod = intent.payment_method;
    const charge = intent.latest_charge;
    const chargeObject = charge !== null && typeof charge === 'object' ? charge : null;
    const refunded = chargeObject ? fromStripeAmount(chargeObject.amount_refunded, intent.currency) : null;
    if (isFailure(refunded)) return refunded;
    const refundedMinor = refunded ? minorColumnOf(refunded) : 0;
    if (isFailure(refundedMinor)) return refundedMinor;

    return {
      id: base.id,
      userId: base.userId,
      customerId: base.customerId,
      subscriptionId: base.subscriptionId,
      providerPaymentId: intent.id,
      amountMinor,
      currency: amount.currency.code,
      status: this.mapPaymentIntentStatus(intent),
      paymentMethod:
        paymentMethod !== null && typeof paymentMethod === 'object'
          ? this.mapPaymentMethodType(paymentMethod.type)
          : 'card',
      description: intent.description,
      failureReason: intent.last_payment_error?.message ?? null,
      receiptUrl: chargeObject?.receipt_url ?? null,
      refunded: refundedMinor > 0,
      refundedAmountMinor: refundedMinor,
      disputeId: base.disputeId,
      disputeStatus: base.disputeStatus,
      metadata: base.metadata,
      createdAt: base.createdAt,
      updatedAt: now(),
    };
  }

  private mapPaymentIntentStatus(intent: Stripe.PaymentIntent): PaymentStatus {
    switch (intent.status) {
      case 'succeeded': {
        return 'succeeded';
      }
      case 'canceled': {
        return 'canceled';
      }
      case 'processing':
      case 'requires_capture': {
        return 'processing';
      }
      case 'requires_action': {
        return 'requires_action';
      }
      case 'requires_payment_method': {
        // A fresh intent waits for a method; one that has a payment error is a failed attempt
        return intent.last_payment_error ? 'failed' : 'pending';
      }
      default: {
        return 'pending';
      }
    }
  }

  /** Charges the payment method now, with the customer present. `metadata` holding a `bigint` or U+0000 is `InvalidInput` (`schema.invalid_input`) before any request. */
  async createPayment(params: {
    customerId: CustomerId;
    amount: Money;
    paymentMethodId: string;
    description?: string;
    metadata?: Record<string, unknown>;
  }) {
    const texts = checkStripeTexts({ paymentMethodId: params.paymentMethodId, description: params.description });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const customer = await this.customerRef(params.customerId);
    if (isFailure(customer)) return customer;

    const paymentId = createPaymentId();
    if (isFailure(paymentId)) return paymentId;
    const amount = stripeAmountOf(params.amount);
    if (isFailure(amount)) return amount;

    const intent = await this.call(
      'stripe.payment_intents.create',
      () =>
        this.stripe.paymentIntents.create({
          // Stripe's own units: JPY is sent as yen, not yen x 100
          amount,
          currency: params.amount.currency.code.toLowerCase(),
          customer: customer.providerCustomerId,
          payment_method: params.paymentMethodId,
          confirm: true,
          // Redirect methods need a return page this call does not have
          automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
          description: params.description,
          metadata: toStripeMetadata({ ...params.metadata, userId: customer.userId, customerId: customer.id }),
          expand: ['payment_method', 'latest_charge'],
        }),
      cardDeclinedOf,
    );
    if (isFailure(intent)) return intent;

    return this.toPayment(intent, {
      id: paymentId,
      userId: customer.userId,
      customerId: customer.id,
      subscriptionId: null,
      metadata: params.metadata ?? null,
      disputeId: null,
      disputeStatus: null,
      createdAt: fromUnix(intent.created),
    });
  }

  async getPayment(paymentId: PaymentId): Promise<Payment | ReadAmountFailure | NotConfigured | null> {
    const references = this.requireReferences();
    if (isFailure(references)) return references;
    const row = is(paymentId, pgTextSchema) ? await references.findPaymentById(paymentId) : null;
    if (!row) return null;

    const intent = await this.call('stripe.payment_intents.retrieve', () =>
      this.stripe.paymentIntents.retrieve(row.providerPaymentId, { expand: ['payment_method', 'latest_charge'] }),
    );
    return this.toPayment(intent, row);
  }

  /** Confirms the payment intent: also how a failed payment is tried again. */
  async confirmPayment(paymentId: PaymentId) {
    const row = await this.paymentRef(paymentId);
    if (isFailure(row)) return row;
    const intent = await this.call(
      'stripe.payment_intents.confirm',
      () => this.stripe.paymentIntents.confirm(row.providerPaymentId, { expand: ['payment_method', 'latest_charge'] }),
      cardDeclinedOf,
    );
    if (isFailure(intent)) return intent;
    return this.toPayment(intent, row);
  }

  async cancelPayment(paymentId: PaymentId) {
    const row = await this.paymentRef(paymentId);
    if (isFailure(row)) return row;
    const intent = await this.call('stripe.payment_intents.cancel', () =>
      this.stripe.paymentIntents.cancel(row.providerPaymentId, { expand: ['payment_method', 'latest_charge'] }),
    );
    return this.toPayment(intent, row);
  }

  /**
   * Refunds the payment's Stripe charge. `paymentId` is our payment id; the Stripe payment intent comes
   * from its row. `idempotencyKey` goes to Stripe, so a retry with the same key gets the first refund back
   * instead of a second one. Stripe forgets a key after 24 hours: look the refund up with `findRefund` first.
   *
   * `refundId` is stored as `metadata.refundId`, over any `refundId` in `metadata`, so `findRefund` can match it.
   * The answer holds the Stripe refund id, its status and Stripe's `failure_reason`. A `pending`, `requires_action`, `failed` or
   * `canceled` refund is returned, not thrown. A key reused with different parameters returns
   * `IdempotencyConflict`; any other Stripe error throws a `PaymentProviderError`.
   * `metadata` holding a `bigint` or U+0000, or an `idempotencyKey` a header cannot carry, is `InvalidInput` (`schema.invalid_input`) before any request.
   */
  async refundPayment(
    paymentId: PaymentId,
    params: {
      refundId: RefundId;
      idempotencyKey: string;
      amount?: Money;
      reason?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<Result<ProviderRefundResult, NotFound | Conflict | SendAmountFailure | NotConfigured | SchemaFailure>> {
    const texts = checkStripeTexts({ refundId: params.refundId });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const idempotencyKey = parse(idempotencyKeySchema, params.idempotencyKey);
    if (isFailure(idempotencyKey)) return idempotencyKey;
    const row = await this.paymentRef(paymentId);
    if (isFailure(row)) return row;
    // The caller names the payment and builds the amount: an amount in another currency is its bug.
    // `RefundService` checks the currency before a refund reaches the provider.
    if (params.amount !== undefined && params.amount.currency.code !== row.currency.toUpperCase()) {
      throw new PaymentProviderError(
        'invalid_request',
        `Refund currency ${params.amount.currency.code} differs from the payment currency ${row.currency}`,
      );
    }
    const amount = params.amount === undefined ? undefined : stripeAmountOf(params.amount);
    if (isFailure(amount)) return amount;

    const refund = await this.call(
      'stripe.refunds.create',
      () =>
        this.stripe.refunds.create(
          {
            payment_intent: row.providerPaymentId,
            // Stripe's own units: JPY is sent as yen, not yen x 100
            amount,
            reason: this.mapRefundReasonToStripe(params.reason),
            // Ours win over the caller's: `findRefund` matches on `refundId`
            metadata: toStripeMetadata({ ...params.metadata, paymentId: row.id, refundId: params.refundId }),
          },
          { idempotencyKey },
        ),
      idempotencyConflictOf,
    );
    if (isFailure(refund)) return refund;
    return this.toRefundResult(refund);
  }

  /**
   * The Stripe refund of our payment whose `metadata.refundId` is `refundId`, or null when Stripe has none.
   * Use it before `refundPayment` once its idempotency key may be older than Stripe's 24 hours, so a late
   * retry never refunds twice. Reads the payment intent's refunds page by page and stops at the match.
   */
  async findRefund(paymentId: PaymentId, refundId: RefundId) {
    const row = await this.paymentRef(paymentId);
    if (isFailure(row)) return row;

    return this.call('stripe.refunds.list', async () => {
      // Stripe has no metadata filter on refunds, and a payment can have many partial refunds: read every page
      for await (const refund of this.stripe.refunds.list({ payment_intent: row.providerPaymentId, limit: 100 })) {
        if (refund.metadata?.['refundId'] === refundId) return this.toRefundResult(refund);
      }
      return null;
    });
  }

  /** A Stripe refund as `refundPayment` and `findRefund` answer it. */
  private toRefundResult(refund: Stripe.Refund) {
    return { providerRefundId: refund.id, status: refund.status, failureReason: refund.failure_reason ?? null };
  }

  private toPaymentMethodInfo(method: Stripe.PaymentMethod, defaultMethodId: string | null): PaymentMethodInfo {
    return {
      id: method.id,
      type: this.mapPaymentMethodType(method.type),
      brand: method.card?.brand ?? method.us_bank_account?.bank_name ?? undefined,
      last4: method.card?.last4 ?? method.us_bank_account?.last4 ?? undefined,
      expiryMonth: method.card?.exp_month,
      expiryYear: method.card?.exp_year,
      isDefault: method.id === defaultMethodId,
    };
  }

  /** The id of the customer's default payment method in Stripe, or null. */
  private async defaultPaymentMethodOf(providerCustomerId: string): Promise<string | null> {
    const stripeCustomer = await this.call('stripe.customers.retrieve', () =>
      this.stripe.customers.retrieve(providerCustomerId),
    );
    if (stripeCustomer.deleted === true) {
      throw new PaymentProviderError('invalid_request', `Stripe customer ${providerCustomerId} was deleted`);
    }
    const method = stripeCustomer.invoice_settings.default_payment_method;
    return typeof method === 'string' ? method : (method?.id ?? null);
  }

  async attachPaymentMethod(params: {
    customerId: CustomerId;
    paymentMethodId: string;
  }): Promise<Result<PaymentMethodInfo, Declined | NotFound | NotConfigured | SchemaFailure>> {
    const texts = checkStripeTexts({ paymentMethodId: params.paymentMethodId });
    if (isFailure(texts)) return texts;
    const customer = await this.customerRef(params.customerId);
    if (isFailure(customer)) return customer;

    const method = await this.call(
      'stripe.payment_methods.attach',
      () => this.stripe.paymentMethods.attach(params.paymentMethodId, { customer: customer.providerCustomerId }),
      cardDeclinedOf,
    );
    if (isFailure(method)) return method;
    return this.toPaymentMethodInfo(method, await this.defaultPaymentMethodOf(customer.providerCustomerId));
  }

  async detachPaymentMethod(paymentMethodId: string): Promise<Result<undefined, SchemaFailure>> {
    const texts = checkStripeTexts({ paymentMethodId });
    if (isFailure(texts)) return texts;
    await this.call('stripe.payment_methods.detach', () => this.stripe.paymentMethods.detach(paymentMethodId));
    return;
  }

  async listPaymentMethods(customerId: CustomerId) {
    const customer = await this.customerRef(customerId);
    if (isFailure(customer)) return customer;

    const methods = await this.call('stripe.payment_methods.list', () =>
      this.stripe.paymentMethods
        .list({ customer: customer.providerCustomerId, limit: 100 })
        .autoPagingToArray({ limit: 10_000 }),
    );
    const defaultMethodId = await this.defaultPaymentMethodOf(customer.providerCustomerId);
    return methods.map(method => this.toPaymentMethodInfo(method, defaultMethodId));
  }

  async setDefaultPaymentMethod(params: { customerId: CustomerId; paymentMethodId: string }) {
    const texts = checkStripeTexts({ paymentMethodId: params.paymentMethodId });
    if (isFailure(texts)) return texts;
    const customer = await this.customerRef(params.customerId);
    if (isFailure(customer)) return customer;

    await this.call('stripe.customers.update', () =>
      this.stripe.customers.update(customer.providerCustomerId, {
        invoice_settings: { default_payment_method: params.paymentMethodId },
      }),
    );
    return;
  }

  /**
   * Checks the signature with Stripe's async `constructEventAsync`, which runs on Node, Bun, Deno and
   * workers (their crypto is async only). A bad signature or an unreadable payload is `isValid: false`.
   */
  async validateWebhook(
    payload: string | Buffer,
    signature: string,
    _timestamp: string,
    _sourceIp: string,
  ): Promise<WebhookValidationResult> {
    try {
      // The async check: Bun, Deno and workers have only async crypto (WebCrypto), where the sync `constructEvent` throws
      const event = await this.stripe.webhooks.constructEventAsync(payload, signature, this.config.webhookSecret);

      return {
        isValid: true,
        provider: 'stripe',
        // An event type we do not model has no event type of ours
        eventType: mapStripeEventType(event.type) ?? undefined,
        data: { ...event.data.object },
      };
    } catch (error) {
      // A bad signature or an unreadable payload is an answer ("not valid"), not a failure
      if (error instanceof Stripe.errors.StripeSignatureVerificationError || error instanceof SyntaxError) {
        return { isValid: false, provider: 'stripe', error: error.message };
      }
      throw mapStripeError(error);
    }
  }

  /**
   * Verify a webhook signature and return the **typed** Stripe event.
   *
   * `validateWebhook` (the provider-agnostic interface method) erases the event payload to
   * `Record<string, unknown>`. The subscription billing preset instead needs the discriminated
   * `Stripe.Event` so it can narrow on `event.type` and read `event.data.object` as a
   * `Stripe.Subscription` with no unsafe cast. A bad, missing or stale signature returns
   * `InvalidWebhookSignature` (the Stripe error is its `cause`); a webhook route answers it with HTTP 400.
   * Async: it uses Stripe's `constructEventAsync`, so it runs on Node, Bun, Deno and workers alike.
   */
  async constructWebhookEvent(payload: string | Buffer, signature: string) {
    try {
      return await this.stripe.webhooks.constructEventAsync(payload, signature, this.config.webhookSecret);
    } catch (error) {
      if (error instanceof Stripe.errors.StripeSignatureVerificationError) {
        return InvalidWebhookSignature({ cause: error });
      }
      // A body Stripe signed that is not JSON: only a holder of the webhook secret can send one
      throw mapStripeError(error);
    }
  }

  async createSetupIntent(customerId: CustomerId, options: { idempotencyKey?: string } = {}) {
    const requestOptions = requestOptionsOf(options.idempotencyKey);
    if (isFailure(requestOptions)) return requestOptions;
    const customer = await this.customerRef(customerId);
    if (isFailure(customer)) return customer;

    const setupIntent = await this.call(
      'stripe.setup_intents.create',
      () =>
        this.stripe.setupIntents.create(
          {
            customer: customer.providerCustomerId,
            usage: 'off_session',
            automatic_payment_methods: { enabled: true },
            metadata: toStripeMetadata({ userId: customer.userId, customerId: customer.id }),
          },
          requestOptions,
        ),
      idempotencyConflictOf,
    );
    if (isFailure(setupIntent)) return setupIntent;

    if (!setupIntent.client_secret) {
      throw new PaymentProviderError('unknown', `Stripe setup intent ${setupIntent.id} has no client secret`);
    }
    return { clientSecret: setupIntent.client_secret, setupIntentId: setupIntent.id };
  }

  async createPaymentIntent(params: {
    customerId: CustomerId;
    amount: Money;
    paymentMethodId?: string;
    automatic: boolean;
    idempotencyKey?: string;
  }) {
    // The package's `createPaymentIntentInputSchema` lets this through (`automatic` defaults to true): returned
    if (params.automatic && params.paymentMethodId === undefined) return PaymentMethodRequired();
    const texts = checkStripeTexts({ paymentMethodId: params.paymentMethodId });
    if (isFailure(texts)) return texts;
    const requestOptions = requestOptionsOf(params.idempotencyKey);
    if (isFailure(requestOptions)) return requestOptions;
    const customer = await this.customerRef(params.customerId);
    if (isFailure(customer)) return customer;
    const amount = stripeAmountOf(params.amount);
    if (isFailure(amount)) return amount;

    const paymentIntent = await this.call(
      'stripe.payment_intents.create',
      () =>
        this.stripe.paymentIntents.create(
          {
            // Stripe's own units: JPY is sent as yen, not yen x 100
            amount,
            currency: params.amount.currency.code.toLowerCase(),
            customer: customer.providerCustomerId,
            payment_method: params.paymentMethodId,
            metadata: toStripeMetadata({ userId: customer.userId, customerId: customer.id }),
            ...(params.automatic
              ? { confirm: true, off_session: true }
              : { automatic_payment_methods: { enabled: true } }),
          },
          requestOptions,
        ),
      declinedOrConflictOf,
    );
    if (isFailure(paymentIntent)) return paymentIntent;

    if (!paymentIntent.client_secret) {
      throw new PaymentProviderError('unknown', `Stripe payment intent ${paymentIntent.id} has no client secret`);
    }
    return { clientSecret: paymentIntent.client_secret, paymentIntentId: paymentIntent.id };
  }

  async createCustomerPortalSession(
    providerCustomerId: string,
    returnUrl: string,
  ): Promise<Result<{ url: string }, SchemaFailure>> {
    const texts = checkStripeTexts({ providerCustomerId, returnUrl });
    if (isFailure(texts)) return texts;
    const session = await this.call('stripe.billing_portal.sessions.create', () =>
      this.stripe.billingPortal.sessions.create({ customer: providerCustomerId, return_url: returnUrl }),
    );
    return { url: session.url };
  }

  /**
   * Create a Stripe Checkout Session for a subscription — the modern hosted subscribe flow.
   *
   * This is the path that actually starts a paid subscription: Stripe hosts the payment page and
   * handles card entry, SCA/3DS, the free trial, tax, and promo codes, then emits
   * `customer.subscription.*` webhooks that the billing preset projects into the `subscriptions`
   * table. We deliberately use Checkout rather than the raw `subscriptions.create` API so we never
   * touch card data (no PCI scope) and get trials + Stripe Tax for free.
   *
   * `trialPeriodDays`, when given, is a whole number from 1 to 730, Stripe's longest trial (a
   * precondition: anything else throws an invariant failure before any request).
   */
  async createCheckoutSession(params: {
    /** Stripe Price ID for the plan being subscribed to. */
    priceId: string;
    successUrl: string;
    cancelUrl: string;
    /** Free-trial length; omit for no trial. */
    trialPeriodDays?: number;
    /** Existing Stripe customer to attach the subscription to, if we already created one. */
    providerCustomerId?: string;
    /** Used only when no `providerCustomerId` — Stripe links/creates a customer by email. */
    customerEmail?: string;
    /** Our internal user id, echoed onto the session + subscription for webhook correlation. */
    clientReferenceId?: string;
    metadata?: Record<string, string>;
    /** Enable Stripe Tax (must be configured on the account) so EU VAT is calculated at checkout. */
    automaticTax?: boolean;
  }): Promise<Result<{ url: string; sessionId: string }, SchemaFailure>> {
    assertWholeCount(params.trialPeriodDays, 'trialPeriodDays', 730);
    const texts = checkStripeTexts({
      priceId: params.priceId,
      successUrl: params.successUrl,
      cancelUrl: params.cancelUrl,
      providerCustomerId: params.providerCustomerId,
      customerEmail: params.customerEmail,
      clientReferenceId: params.clientReferenceId,
    });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const session = await this.call('stripe.checkout.sessions.create', () =>
      this.stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: params.priceId, quantity: 1 }],
        // `customer` and `customer_email` are mutually exclusive in Checkout.
        customer: params.providerCustomerId,
        customer_email: params.providerCustomerId ? undefined : params.customerEmail,
        client_reference_id: params.clientReferenceId,
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
        allow_promotion_codes: true,
        ...(params.automaticTax ? { automatic_tax: { enabled: true } } : {}),
        subscription_data: {
          ...(params.trialPeriodDays ? { trial_period_days: params.trialPeriodDays } : {}),
          ...(params.metadata ? { metadata: params.metadata } : {}),
        },
        metadata: params.metadata,
      }),
    );

    if (!session.url) {
      throw new PaymentProviderError('unknown', `Stripe Checkout session ${session.id} came back without a URL`);
    }
    return { url: session.url, sessionId: session.id };
  }

  /**
   * Create a Stripe Checkout Session for a one-time payment: a physical order such as a printed book.
   *
   * Every line item carries its own name, picture and price, so no Stripe Product or Price is saved first.
   * With `shipping`, Checkout asks for a shipping address in one of `allowedCountries` and offers the
   * `options` with their prices; the address and the recipient's name come back in `getCheckoutSession`
   * and in the `checkout.session.completed` webhook. With `automaticTax`, Stripe Tax adds or includes the
   * tax of the buyer's address (EU VAT); the account must have Stripe Tax set up.
   *
   * `metadata` is put on the session and on its PaymentIntent, so a `charge.refunded` event can be traced too.
   *
   * Preconditions (an invariant failure, thrown before any request): every line item and shipping option
   * is in one currency, and a `quantity` is a whole number from 1 to 999,999. Returned before any request:
   * 1 to 100 line items, 1 to 5 shipping options, 1 to 300 allowed countries of two capital letters, text
   * Stripe cannot take, `metadata` Stripe refuses (more than 50 keys, a key past 40 or a value past 500
   * characters) or an `idempotencyKey` a header cannot carry are `InvalidInput` (`schema.invalid_input`);
   * an amount Stripe cannot take is `ProviderAmount` or `AmountOutOfRange`. A key reused with other
   * parameters returns `IdempotencyConflict`.
   */
  async createPaymentCheckoutSession(params: {
    lineItems: {
      name: string;
      /** The price of one item. */
      amount: Money;
      quantity?: number;
      description?: string;
      /** A public `https:` picture of the item, shown on the Checkout page. */
      imageUrl?: string;
      /** A Stripe Tax product code, such as `txcd_35010000` for printed books. Stripe's default code when left out. */
      taxCode?: string;
    }[];
    successUrl: string;
    cancelUrl: string;
    shipping?: {
      /** ISO 3166-1 alpha-2 codes, such as `RO` or `DE`. */
      allowedCountries: string[];
      options: {
        name: string;
        amount: Money;
        /** Business days to delivery, shown on the Checkout page. */
        deliveryDays?: { minimum: number; maximum: number };
        taxCode?: string;
      }[];
    };
    /**
     * Turn on Stripe Tax. `inclusive`: the amounts already hold the tax (EU consumer prices);
     * `exclusive`: Stripe adds the tax on top.
     */
    automaticTax?: { taxBehavior: 'inclusive' | 'exclusive' };
    /** Ask for a phone number: some print partners need one for the courier. */
    collectPhone?: boolean;
    providerCustomerId?: string;
    /** Used only without `providerCustomerId`: fills the email field on the Checkout page. */
    customerEmail?: string;
    /** Our own id for the order, echoed on the session as `client_reference_id`. */
    clientReferenceId?: string;
    metadata?: Record<string, string>;
    /** A Checkout page language, such as `ro` or `auto`. Stripe's default (`auto`) when left out. */
    locale?: Stripe.Checkout.SessionCreateParams.Locale;
    idempotencyKey?: string;
  }) {
    const lists = parse(paymentCheckoutListsSchema, {
      lineItems: params.lineItems,
      options: params.shipping?.options,
      allowedCountries: params.shipping?.allowedCountries,
      taxBehavior: params.automaticTax?.taxBehavior,
      metadata: params.metadata,
    });
    if (isFailure(lists)) return lists;
    const first = params.lineItems[0];
    invariant(first !== undefined, '[@arki/payments] a payment checkout needs at least one line item');
    const currency = first.amount.currency;
    const texts = checkStripeTexts(paymentCheckoutTextsOf(params));
    if (isFailure(texts)) return texts;
    const requestOptions = requestOptionsOf(params.idempotencyKey);
    if (isFailure(requestOptions)) return requestOptions;
    const taxBehavior = params.automaticTax?.taxBehavior;

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
    for (const item of params.lineItems) {
      invariant(
        item.quantity === undefined ||
          (Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 999_999),
        '[@arki/payments] a checkout line item quantity must be a whole number from 1 to 999,999',
      );
      const unitAmount = stripeAmountOf(sameCurrency(item.amount, currency));
      if (isFailure(unitAmount)) return unitAmount;
      lineItems.push({
        quantity: item.quantity ?? 1,
        price_data: {
          currency: currency.code.toLowerCase(),
          // Stripe's own units: JPY is sent as yen, not yen x 100
          unit_amount: unitAmount,
          tax_behavior: taxBehavior,
          product_data: {
            name: item.name,
            description: item.description,
            images: item.imageUrl === undefined ? undefined : [item.imageUrl],
            tax_code: item.taxCode,
          },
        },
      });
    }

    const shippingOptions: Stripe.Checkout.SessionCreateParams.ShippingOption[] = [];
    for (const option of params.shipping?.options ?? []) {
      const days = option.deliveryDays;
      invariant(
        days === undefined ||
          (Number.isSafeInteger(days.minimum) && Number.isSafeInteger(days.maximum) && days.minimum >= 1 && days.minimum <= days.maximum),
        '[@arki/payments] shipping deliveryDays must be whole days, minimum 1 and at most maximum',
      );
      const amount = stripeAmountOf(sameCurrency(option.amount, currency));
      if (isFailure(amount)) return amount;
      shippingOptions.push({
        shipping_rate_data: {
          type: 'fixed_amount',
          display_name: option.name,
          fixed_amount: { amount, currency: currency.code.toLowerCase() },
          tax_behavior: taxBehavior,
          tax_code: option.taxCode,
          delivery_estimate:
            days === undefined
              ? undefined
              : {
                  minimum: { unit: 'business_day', value: days.minimum },
                  maximum: { unit: 'business_day', value: days.maximum },
                },
        },
      });
    }

    const session = await this.call(
      'stripe.checkout.sessions.create',
      () =>
        this.stripe.checkout.sessions.create(
          {
            mode: 'payment',
            line_items: lineItems,
            // `customer` and `customer_email` are mutually exclusive in Checkout
            customer: params.providerCustomerId,
            customer_email: params.providerCustomerId ? undefined : params.customerEmail,
            client_reference_id: params.clientReferenceId,
            success_url: params.successUrl,
            cancel_url: params.cancelUrl,
            locale: params.locale,
            ...(params.shipping
              ? {
                  shipping_address_collection: { allowed_countries: params.shipping.allowedCountries },
                  shipping_options: shippingOptions,
                }
              : {}),
            ...(params.collectPhone ? { phone_number_collection: { enabled: true } } : {}),
            ...(taxBehavior ? { automatic_tax: { enabled: true } } : {}),
            metadata: params.metadata,
            payment_intent_data: params.metadata ? { metadata: params.metadata } : undefined,
          },
          requestOptions,
        ),
      idempotencyConflictOf,
    );
    if (isFailure(session)) return session;

    if (!session.url) {
      throw new PaymentProviderError('unknown', `Stripe Checkout session ${session.id} came back without a URL`);
    }
    return { url: session.url, sessionId: session.id };
  }

  /**
   * A Checkout Session as it stands now: status, what was paid (total, tax, shipping), the buyer, the
   * shipping address with the recipient's name, and the PaymentIntent holding the money. Null when Stripe
   * has no session with this id. Reads both payment and subscription sessions.
   *
   * Returns `InvalidInput` for an id Stripe cannot take or a session body the schema refuses, and the
   * `@arki/money` failure of an amount Stripe sent that is not a valid `Money`.
   */
  async getCheckoutSession(sessionId: string) {
    const texts = checkStripeTexts({ sessionId });
    if (isFailure(texts)) return texts;
    // An id Stripe never made answers 404: that is "no such session", not a fault
    const session = await this.call(
      'stripe.checkout.sessions.retrieve',
      () => this.stripe.checkout.sessions.retrieve(sessionId),
      error => (error instanceof Stripe.errors.StripeInvalidRequestError && error.statusCode === 404 ? null : undefined),
    );
    if (session === null) return null;
    return toPaymentCheckout(session);
  }

  /**
   * Refund a Stripe PaymentIntent we hold no `payments` row for, such as a one-time Checkout payment
   * (`paymentIntentId` from `getCheckoutSession` or the webhook). With no `amount`, the whole rest of the
   * payment is refunded. For a payment with a row, use `refundPayment` or `RefundService`.
   *
   * The answer holds the Stripe refund id, its status and Stripe's `failure_reason`. A key reused with
   * other parameters returns `IdempotencyConflict`. Text Stripe cannot take, `metadata` holding a `bigint`
   * or U+0000, or an `idempotencyKey` a header cannot carry is `InvalidInput` before any request; an
   * amount Stripe cannot take is `ProviderAmount` or `AmountOutOfRange`.
   */
  async refundPaymentIntent(
    paymentIntentId: string,
    params: { idempotencyKey: string; amount?: Money; reason?: string; metadata?: Record<string, unknown> },
  ) {
    const texts = checkStripeTexts({ paymentIntentId });
    if (isFailure(texts)) return texts;
    const metadata = checkMetadata(params.metadata);
    if (isFailure(metadata)) return metadata;
    const idempotencyKey = parse(idempotencyKeySchema, params.idempotencyKey);
    if (isFailure(idempotencyKey)) return idempotencyKey;
    const amount = params.amount === undefined ? undefined : stripeAmountOf(params.amount);
    if (isFailure(amount)) return amount;

    const refund = await this.call(
      'stripe.refunds.create',
      () =>
        this.stripe.refunds.create(
          {
            payment_intent: paymentIntentId,
            amount,
            reason: this.mapRefundReasonToStripe(params.reason),
            metadata: toStripeMetadata(params.metadata),
          },
          { idempotencyKey },
        ),
      idempotencyConflictOf,
    );
    if (isFailure(refund)) return refund;
    return this.toRefundResult(refund);
  }

  // Tax-related methods

  /**
   * The tax Stripe calculates for the line items. Precondition: every line item is in `currency` (one
   * calculation has one currency); one in another currency throws an invariant failure before any request.
   * At most `MAX_BATCH_ITEMS` (1,000) line items, and as many tax ids: more is `InvalidInput` (`schema.invalid_input`).
   */
  async calculateTax(params: {
    customerId: CustomerId;
    /** Every line item is in `currency`: one calculation has one currency. */
    lineItems: {
      amount: Money;
      reference: string;
      taxCode?: string;
    }[];
    currency: string;
    customerDetails?: {
      address?: {
        line1?: string;
        line2?: string;
        city?: string;
        state?: string;
        postalCode?: string;
        country?: string;
      };
      taxIds?: {
        type: string;
        value: string;
      }[];
    };
  }): Promise<
    | {
        amountTotal: Money;
        taxAmountExclusive: Money;
        taxAmountInclusive: Money;
        taxBreakdown: {
          amount: Money;
          rate: number;
          /** The jurisdiction's display name, such as `California`. Not unique: use `country`, `state` and `level` to tell places apart. */
          jurisdiction: string;
          /** Two-letter country code of the jurisdiction. */
          country: string;
          /** ISO 3166-2 subdivision code without the country prefix, such as `NY`. Absent for a country-level tax. */
          state?: string;
          /** `country`, `state`, `county`, `city` or `district` (Stripe may add more). */
          level: string;
          taxCode?: string;
        }[];
      }
    | MoneyFailure
    | SchemaFailure
    | FailureOf<typeof TaxAddressIncomplete>
  > {
    const lists = parse(taxListsSchema, { lineItems: params.lineItems, taxIds: params.customerDetails?.taxIds });
    if (isFailure(lists)) return lists;
    const texts = checkStripeTexts(taxTextsOf(params));
    if (isFailure(texts)) return texts;
    const request = toTaxCalculationParams(params);
    if (isFailure(request)) return request;
    const calculation = await this.call('stripe.tax.calculations.create', () =>
      this.stripe.tax.calculations.create(request),
    );

    const amountTotal = fromStripeAmount(calculation.amount_total, calculation.currency);
    if (isFailure(amountTotal)) return amountTotal;
    const taxAmountExclusive = fromStripeAmount(calculation.tax_amount_exclusive, calculation.currency);
    if (isFailure(taxAmountExclusive)) return taxAmountExclusive;
    const taxAmountInclusive = fromStripeAmount(calculation.tax_amount_inclusive, calculation.currency);
    if (isFailure(taxAmountInclusive)) return taxAmountInclusive;

    const taxBreakdown = [];
    for (const item of calculation.line_items?.data ?? []) {
      for (const breakdown of item.tax_breakdown ?? []) {
        const amount = fromStripeAmount(breakdown.amount, calculation.currency);
        if (isFailure(amount)) return amount;
        taxBreakdown.push({
          amount,
          rate:
            typeof breakdown.tax_rate_details?.percentage_decimal === 'number'
              ? breakdown.tax_rate_details.percentage_decimal
              : Number.parseFloat(String(breakdown.tax_rate_details?.percentage_decimal || 0)),
          jurisdiction: breakdown.jurisdiction.display_name,
          country: breakdown.jurisdiction.country,
          state: breakdown.jurisdiction.state ?? undefined,
          level: breakdown.jurisdiction.level,
          taxCode: item.tax_code,
        });
      }
    }

    return { amountTotal, taxAmountExclusive, taxAmountInclusive, taxBreakdown };
  }

  /**
   * Records a sale or a refund with Stripe Tax, for tax reporting.
   *
   * - `sale`: calculates the tax of the line items, then records that calculation as a transaction.
   * - `refund`: reverses `originalTransactionId`, a transaction recorded earlier. Without `lineItems`
   *   the whole transaction is reversed. With them, the refunded total (tax included) is reversed.
   *
   * The totals are read from the line items of the recorded transaction: negative for a refund.
   *
   * At most `MAX_BATCH_ITEMS` (1,000) line items, and as many tax ids: more is `InvalidInput` (`schema.invalid_input`).
   *
   * Preconditions (an invariant failure before any request): every line item is in `currency`, and a
   * `quantity`, when given, is a whole number of 1 or more.
   */
  async createTaxTransaction(params: TaxTransactionParams) {
    const lists = parse(taxListsSchema, { lineItems: params.lineItems, taxIds: params.customerDetails?.taxIds });
    if (isFailure(lists)) return lists;
    assertQuantities(params.lineItems);
    const texts = checkStripeTexts(taxTextsOf(params));
    if (isFailure(texts)) return texts;
    const transaction =
      params.type === 'refund' ? await this.reverseTaxTransaction(params) : await this.recordTaxSale(params);
    if (isFailure(transaction)) return transaction;

    const lines = transaction.line_items?.data;
    if (!lines) {
      throw new PaymentProviderError(
        'unknown',
        `Stripe tax transaction ${transaction.id} came back without line items`,
      );
    }
    const currency = Currency.parse(transaction.currency.toUpperCase());
    if (isFailure(currency)) return currency;
    let net = Money.zero(currency);
    let taxExclusive = net;
    let taxInclusive = net;
    for (const line of lines) {
      const tax = fromStripeAmount(line.amount_tax, transaction.currency);
      if (isFailure(tax)) return tax;
      const lineAmount = fromStripeAmount(line.amount, transaction.currency);
      if (isFailure(lineAmount)) return lineAmount;
      net = net.plus(lineAmount);
      if (line.tax_behavior === 'inclusive') {
        taxInclusive = taxInclusive.plus(tax);
      } else {
        taxExclusive = taxExclusive.plus(tax);
      }
    }

    return {
      id: transaction.id,
      // Exclusive tax is on top of the line amounts; inclusive tax is already in them
      amountTotal: net.plus(taxExclusive),
      taxAmountExclusive: taxExclusive,
      taxAmountInclusive: taxInclusive,
    };
  }

  private async recordTaxSale(params: TaxTransactionParams) {
    const customer = params.customerId === undefined ? undefined : await this.customerRef(params.customerId);
    if (isFailure(customer)) return customer;

    const request = toTaxCalculationParams(params);
    if (isFailure(request)) return request;
    const calculation = await this.call('stripe.tax.calculations.create', () =>
      this.stripe.tax.calculations.create({ ...request, customer: customer?.providerCustomerId }),
    );
    if (!calculation.id) {
      throw new PaymentProviderError('unknown', 'Stripe tax calculation has no id, so it cannot be recorded');
    }
    const calculationId = calculation.id;

    return this.call('stripe.tax.transactions.create_from_calculation', () =>
      this.stripe.tax.transactions.createFromCalculation({
        calculation: calculationId,
        reference: params.reference,
        expand: ['line_items'],
      }),
    );
  }

  /**
   * A refund without `originalTransactionId` throws: it is the caller's own typed value, and
   * `TaxService.createTaxTransaction` finds the original sale before it calls this.
   */
  private async reverseTaxTransaction(params: TaxTransactionParams) {
    if (params.originalTransactionId === undefined) {
      throw new PaymentProviderError(
        'invalid_request',
        'A tax refund needs originalTransactionId: the sale it reverses',
      );
    }
    const originalTransactionId = params.originalTransactionId;

    let reversal: Stripe.Tax.TransactionCreateReversalParams = {
      mode: 'full',
      original_transaction: originalTransactionId,
      reference: params.reference,
      expand: ['line_items'],
    };
    if (params.lineItems.length > 0) {
      const currency = stripeCurrencyOf(params.currency);
      if (isFailure(currency)) return currency;
      // Stripe wants the refunded total, tax included, as a negative integer
      const refunded = stripeAmountOf(
        sum(
          params.lineItems.map(item => lineTotal(item, currency)),
          currency,
        ),
      );
      if (isFailure(refunded)) return refunded;
      reversal = { ...reversal, mode: 'partial', flat_amount: -refunded };
    }

    return this.call('stripe.tax.transactions.create_reversal', () =>
      this.stripe.tax.transactions.createReversal(reversal),
    );
  }

  async getTaxSettings(): Promise<{
    defaultTaxCode: string;
    headOfficeLocation?: {
      address: {
        country: string;
        state?: string;
        city?: string;
        line1?: string;
        postalCode?: string;
      };
    };
    taxRegistrations: {
      country: string;
      type: string;
      status: string;
    }[];
  }> {
    const settings = await this.call('stripe.tax.settings.retrieve', () => this.stripe.tax.settings.retrieve());
    const registrations = await this.call('stripe.tax.registrations.list', () =>
      this.stripe.tax.registrations.list({ status: 'all', limit: 100 }).autoPagingToArray({ limit: 10_000 }),
    );

    const headOffice = settings.head_office?.address;
    return {
      // Stripe's general tax code, which applies when the account sets no default
      defaultTaxCode: settings.defaults.tax_code || 'txcd_10000000',
      headOfficeLocation: headOffice?.country
        ? {
            address: {
              country: headOffice.country,
              state: headOffice.state || undefined,
              city: headOffice.city || undefined,
              line1: headOffice.line1 || undefined,
              postalCode: headOffice.postal_code || undefined,
            },
          }
        : undefined,
      taxRegistrations: registrations.map(registration => {
        // One option object per registration, keyed by country: it names the registration type
        const [option] = Object.values(registration.country_options);
        return {
          country: registration.country,
          type: option && 'type' in option && typeof option.type === 'string' ? option.type : 'unknown',
          status: registration.status,
        };
      }),
    };
  }

  async healthCheck(): Promise<{ status: 'healthy' | 'degraded' | 'unhealthy'; details?: string }> {
    try {
      await this.call('stripe.events.list', () => this.stripe.events.list({ limit: 1 }));
      return { status: 'healthy' };
    } catch (error) {
      const failure = error instanceof Error ? error : new Error('Unknown error');
      // A rate limit says Stripe is up and refusing for now: degraded, not down
      const degraded = error instanceof PaymentProviderError && error.code === 'rate_limited';
      return { status: degraded ? 'degraded' : 'unhealthy', details: failure.message };
    }
  }

  // Stripe-specific helper methods
  private mapBillingIntervalToStripe(interval: BillingInterval): Stripe.PriceCreateParams.Recurring.Interval {
    switch (interval) {
      case 'daily': {
        return 'day';
      }
      case 'weekly': {
        return 'week';
      }
      case 'monthly': {
        return 'month';
      }
      case 'yearly': {
        return 'year';
      }
      default: {
        return 'month';
      }
    }
  }

  private mapStripeIntervalToBilling(interval: Stripe.Price.Recurring.Interval): BillingInterval {
    switch (interval) {
      case 'day': {
        return 'daily';
      }
      case 'week': {
        return 'weekly';
      }
      case 'month': {
        return 'monthly';
      }
      case 'year': {
        return 'yearly';
      }
      default: {
        throw new PaymentProviderError('unknown', `Stripe billing interval ${interval} is not supported`);
      }
    }
  }

  private mapRefundReasonToStripe(reason?: string): Stripe.RefundCreateParams.Reason | undefined {
    if (!reason) return undefined;

    const reasonMap: Record<string, Stripe.RefundCreateParams.Reason> = {
      customer_request: 'requested_by_customer',
      duplicate_charge: 'duplicate',
      fraudulent_transaction: 'fraudulent',
      service_not_delivered: 'requested_by_customer',
      billing_error: 'requested_by_customer',
      technical_issue: 'requested_by_customer',
      goodwill_gesture: 'requested_by_customer',
      chargeback_prevention: 'requested_by_customer',
      other: 'requested_by_customer',
    };

    return reasonMap[reason] || 'requested_by_customer';
  }
}
