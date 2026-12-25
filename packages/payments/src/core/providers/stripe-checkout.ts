/**
 * Reads a Stripe Checkout Session into the shape an app keeps for a one-time order
 *
 * One reader for both doors: `StripeProvider.getCheckoutSession` (a session Stripe sent back on
 * request) and `parseStripeCheckoutSession` (a session a `checkout.session.*` webhook carries).
 * The session is outside data either way, so it goes through a schema: a body that does not match
 * returns `InvalidInput`, an amount `@arki/money` cannot hold returns that money failure.
 */
import type { Money } from '@arki/money';
import { z } from '@arki/contracts';
import type { SuccessOf } from '@arki/failure';
import { isFailure } from '@arki/failure';
import { fromStripeAmount } from '@arki/money/stripe';
import { parse } from '@arki/schema';

import { pgVarcharSchema } from '../pg-values.js';

/** A Stripe object id as the `provider_*_id` columns hold it: 1 to 255 characters, no U+0000. */
const stripeIdSchema = pgVarcharSchema(255).min(1);

/** The Checkout modes. Stripe adds no others without a new API version. */
export const checkoutModeValues = ['payment', 'subscription', 'setup'] as const;
export const checkoutPaymentStatusValues = ['paid', 'unpaid', 'no_payment_required'] as const;
export const checkoutStatusValues = ['open', 'complete', 'expired'] as const;

const stripeAddressSchema = z.object({
  line1: z.string().nullish(),
  line2: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  postal_code: z.string().nullish(),
  country: z.string().nullish(),
});

/** Only the fields an order needs are read; any other field of the session is ignored. */
export const stripeCheckoutSessionSchema = z.object({
  id: stripeIdSchema,
  mode: z.enum(checkoutModeValues),
  status: z.enum(checkoutStatusValues).nullish(),
  payment_status: z.enum(checkoutPaymentStatusValues),
  /** A string, or the PaymentIntent object when the caller expanded it. */
  payment_intent: z.union([stripeIdSchema, z.object({ id: stripeIdSchema })]).nullish(),
  client_reference_id: z.string().nullish(),
  metadata: z.record(z.string(), z.string()).nullish(),
  currency: z.string().length(3).nullish(),
  amount_subtotal: z.number().nullish(),
  amount_total: z.number().nullish(),
  total_details: z.object({ amount_tax: z.number(), amount_shipping: z.number().nullish() }).nullish(),
  customer_email: z.string().nullish(),
  customer_details: z
    .object({ email: z.string().nullish(), name: z.string().nullish(), phone: z.string().nullish() })
    .nullish(),
  /** Where Stripe API versions from 2025-03 keep the shipping address the buyer typed. */
  collected_information: z
    .object({
      shipping_details: z.object({ name: z.string(), address: stripeAddressSchema }).nullish(),
    })
    .nullish(),
});

/** An amount in Stripe's units of `currency` as `Money`; null when Stripe sent no amount or no currency. */
function moneyOrNull(amount: number | null | undefined, currency: string | null | undefined) {
  if (amount === null || amount === undefined || currency === null || currency === undefined) return null;
  return fromStripeAmount(amount, currency);
}

/**
 * The order facts of a Checkout Session: what was paid (total, tax, shipping), who paid, where it ships
 * and which PaymentIntent holds the money. Returns `InvalidInput` (`schema.invalid_input`) for a session
 * the schema refuses and the `@arki/money` failure of an amount Stripe sent that is not a valid `Money`.
 */
export function toPaymentCheckout(session: unknown) {
  const read = parse(stripeCheckoutSessionSchema, session);
  if (isFailure(read)) return read;

  const amounts: Record<'subtotal' | 'total' | 'tax' | 'shipping', Money | null> = {
    subtotal: null,
    total: null,
    tax: null,
    shipping: null,
  };
  const sent = {
    subtotal: read.amount_subtotal,
    total: read.amount_total,
    tax: read.total_details?.amount_tax,
    shipping: read.total_details?.amount_shipping,
  };
  for (const key of ['subtotal', 'total', 'tax', 'shipping'] as const) {
    const amount = moneyOrNull(sent[key], read.currency);
    if (isFailure(amount)) return amount;
    amounts[key] = amount;
  }

  const shipping = read.collected_information?.shipping_details;
  const intent = read.payment_intent;
  return {
    sessionId: read.id,
    mode: read.mode,
    status: read.status ?? null,
    paymentStatus: read.payment_status,
    /** The PaymentIntent that holds the money: what `refundPaymentIntent` takes. Null until the buyer pays. */
    paymentIntentId: intent === null || intent === undefined ? null : typeof intent === 'string' ? intent : intent.id,
    clientReferenceId: read.client_reference_id ?? null,
    metadata: read.metadata ?? {},
    amountSubtotal: amounts.subtotal,
    amountTotal: amounts.total,
    amountTax: amounts.tax,
    amountShipping: amounts.shipping,
    buyer: {
      email: read.customer_details?.email ?? read.customer_email ?? null,
      name: read.customer_details?.name ?? null,
      phone: read.customer_details?.phone ?? null,
    },
    shipping:
      shipping === null || shipping === undefined
        ? null
        : {
            /** The recipient's name, as typed in Checkout. A gift ships to someone other than the buyer. */
            name: shipping.name,
            address: {
              line1: shipping.address.line1 ?? null,
              line2: shipping.address.line2 ?? null,
              city: shipping.address.city ?? null,
              state: shipping.address.state ?? null,
              postalCode: shipping.address.postal_code ?? null,
              country: shipping.address.country ?? null,
            },
          },
  };
}

/** A Checkout Session as `getCheckoutSession` and `parseStripeCheckoutSession` return it. */
export type PaymentCheckout = SuccessOf<typeof toPaymentCheckout>;
