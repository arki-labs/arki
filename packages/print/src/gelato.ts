/**
 * Gelato API client (order API v4, product API v3; https://dashboard.gelato.com/docs/). One `gelato()`
 * per API key. Its test mode is the draft order (`draft: true`): Gelato keeps it, never prints it
 * and never charges for it.
 *
 * Page counts and cover sizes are read live from Gelato (`validPageCounts`, `cover-dimensions`), so
 * they follow Gelato's catalog. The product ids and inside-page bleed in `BOOKS` are written here;
 * the live tests check every id against Gelato's product API.
 */
import { z } from 'zod';

import { invariant, isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import type {
  BookBinding,
  BookSize,
  CoverBox,
  CoverDimensions,
  CreateOrderInput,
  FetchFn,
  PageRules,
  PrintAddress,
  PrintOrder,
  PrintOrderStatus,
  PrintOrderUpdate,
  PrintProduct,
  PrintQuote,
  PrintTracking,
  PrintWebhook,
  QuoteInput,
  ShippingMethod,
} from './types.js';
import { amountSchema, partnerMoney } from './amounts.js';
import { PrintPageCountUnsupported, PrintUnexpectedAnswer, PrintWebhookUnverified } from './failures.js';
import { callPartner, readAnswer, readBody, readJson } from './http.js';
import { sameSecret } from './signature.js';
import { bookBindings, bookSizes } from './types.js';
import { createOrderInputSchema, printProductSchema, quoteInputSchema } from './zod.js';

const PARTNER = 'gelato';

const ORDER_API = 'https://order.gelatoapis.com/v4/orders';
const PRODUCT_API = 'https://product.gelatoapis.com/v3/products';

/** Gelato's photo-book page sizes (mm) and the size and orientation parts of their product ids. */
const BOOKS = {
  square: { trim: { width: 210, height: 210 }, format: '210x210-mm-8x8-inch', orientation: 'ver' },
  landscape: { trim: { width: 280, height: 210 }, format: '210x280-mm-8x11-inch', orientation: 'hor' },
  portrait: { trim: { width: 210, height: 280 }, format: '210x280-mm-8x11-inch', orientation: 'ver' },
} as const satisfies Record<BookSize, { trim: PrintProduct['trim']; format: string; orientation: 'ver' | 'hor' }>;

/** 170 gsm silk inside pages, matt-laminated cover; hardcover boards wrap a 130 gsm print, softcover a 250 gsm card. */
const BINDINGS = {
  hardcover: { family: 'photobooks-hardcover', coverPaper: '130-gsm-65-lb-cover-coated-silk' },
  softcover: { family: 'photobooks-softcover', coverPaper: '250-gsm-100-lb-cover-coated-silk' },
} as const satisfies Record<BookBinding, { family: string; coverPaper: string }>;

/** Inside-page bleed and safe margin for Gelato photo books (mm). Check against a downloaded Gelato template. */
const BLEED = 4;
const SAFE_MARGIN = 10;

function gelatoProduct(size: BookSize, binding: BookBinding) {
  const book = BOOKS[size];
  const cover = BINDINGS[binding];
  const product: PrintProduct = {
    partner: PARTNER,
    id:
      `${cover.family}_pf_${book.format}_pt_170-gsm-65lb-coated-silk_cl_4-4_ccl_4-4_bt_glued-left` +
      `_ct_matt-lamination_prt_1-0_cpt_${cover.coverPaper}_${book.orientation}`,
    size,
    binding,
    trim: book.trim,
    bleed: BLEED,
    safeMargin: SAFE_MARGIN,
    fileLayout: 'single-pdf',
  };
  return product;
}

const PRODUCTS: readonly PrintProduct[] = bookSizes.flatMap(size => bookBindings.map(binding => gelatoProduct(size, binding)));

const productSchema = z.object({ productUid: z.string(), validPageCounts: z.array(z.number().int().positive()).min(1) });

const boxSchema = z.object({ width: z.number(), height: z.number(), left: z.number(), top: z.number() });

const coverPartsSchema = z.object({
  measureUnit: z.literal('mm'),
  contentBackSize: boxSchema,
  spineSize: boxSchema,
  contentFrontSize: boxSchema,
  wraparoundInsideSize: boxSchema.optional(),
  wraparoundEdgeSize: boxSchema.optional(),
  jointBackSize: boxSchema.optional(),
  jointFrontSize: boxSchema.optional(),
  bleedSize: boxSchema.optional(),
});

/**
 * Gelato's docs show the cover parts at the top level; the published client types wrap them in
 * `products: [...]`. Both are read; the parts themselves are the same.
 */
const coverSchema = z.union([coverPartsSchema, z.object({ products: z.tuple([coverPartsSchema]) })]);

const quoteSchema = z.object({
  quotes: z.tuple([
    z.object({
      shipmentMethods: z.array(
        z.object({
          name: z.string(),
          shipmentMethodUid: z.string(),
          price: amountSchema,
          currency: z.string(),
          minDeliveryDays: z.number().nullish(),
          maxDeliveryDays: z.number().nullish(),
        }),
      ),
      products: z.tuple([z.object({ price: amountSchema, currency: z.string() })]),
    }),
  ]),
});

const packageSchema = z.object({ trackingCode: z.string().nullish(), trackingUrl: z.string().nullish() });

const orderSchema = z.object({
  id: z.string(),
  orderReferenceId: z.string().nullish(),
  fulfillmentStatus: z.string(),
  shipment: z
    .object({ shipmentMethodName: z.string().nullish(), packages: z.array(packageSchema).nullish() })
    .nullish(),
});

const fulfillmentSchema = z.object({
  trackingCode: z.string().nullish(),
  trackingUrl: z.string().nullish(),
  shipmentMethodName: z.string().nullish(),
});

const webhookSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('order_status_updated'),
    orderId: z.string(),
    orderReferenceId: z.string().nullish(),
    fulfillmentStatus: z.string(),
    items: z.array(z.object({ fulfillments: z.array(fulfillmentSchema).nullish() })).nullish(),
  }),
  z.object({
    event: z.literal('order_item_tracking_code_updated'),
    orderId: z.string(),
    orderReferenceId: z.string().nullish(),
    trackingCode: z.string().nullish(),
    trackingUrl: z.string().nullish(),
    shipmentMethodName: z.string().nullish(),
  }),
]);

/** Every order `fulfillmentStatus` Gelato documents, including the ones its postbacks send. */
const GELATO_STATUSES = [
  'created',
  'uploading',
  'passed',
  'failed',
  'canceled',
  'printed',
  'shipped',
  'in_transit',
  'delivered',
  'returned',
  'draft',
  'pending_approval',
  'not_connected',
  'on_hold',
] as const;

/** Gelato's statuses onto the shared list. `passed` means accepted and sent to a print house. */
const STATUSES = {
  created: 'created',
  uploading: 'created',
  draft: 'created',
  pending_approval: 'created',
  not_connected: 'created',
  on_hold: 'created',
  passed: 'in_production',
  printed: 'in_production',
  shipped: 'shipped',
  in_transit: 'shipped',
  delivered: 'delivered',
  canceled: 'cancelled',
  failed: 'failed',
  returned: 'failed',
} as const satisfies Record<(typeof GELATO_STATUSES)[number], PrintOrderStatus>;

const statusSchema = z.enum(GELATO_STATUSES);

export type GelatoOptions = {
  /** API key from the Gelato dashboard (Developer → API keys). Sent as `X-API-KEY`. */
  readonly apiKey: string;
  /**
   * The header Gelato adds to every webhook (Developer → Webhooks → authorization, type "HTTP
   * header"). Gelato does not sign webhooks; this shared secret is what `verifyWebhook` checks.
   */
  readonly webhook?: { readonly header: string; readonly secret: string };
  /** Sent as `customerReferenceId` on every order and quote. Default: the order's reference. */
  readonly customerReference?: string;
  /** For tests. Default `globalThis.fetch`. */
  readonly fetch?: FetchFn;
  /** Longest wait for one Gelato answer, in milliseconds. Default 30 000. */
  readonly timeoutMs?: number;
};


function gelatoAddress(address: PrintAddress) {
  return {
    firstName: address.firstName,
    lastName: address.lastName,
    ...(address.company === undefined ? {} : { companyName: address.company }),
    addressLine1: address.line1,
    ...(address.line2 === undefined ? {} : { addressLine2: address.line2 }),
    city: address.city,
    postCode: address.postCode,
    ...(address.state === undefined ? {} : { state: address.state }),
    country: address.country,
    email: address.email,
    phone: address.phone,
  };
}

/**
 * @example
 * const print = gelato({ apiKey: env.GELATO_API_KEY, webhook: { header: 'x-webhook-secret', secret: env.GELATO_WEBHOOK_SECRET } });
 * const book = print.findProduct({ size: 'portrait', binding: 'softcover' });
 */
export function gelato(options: GelatoOptions) {
  invariant(options.apiKey.trim() !== '', 'gelato: apiKey is empty');
  const fetchFn = options.fetch ?? globalThis.fetch;
  const headers = { 'X-API-KEY': options.apiKey };
  /** `validPageCounts` per product id; a product's counts do not change while the process runs. */
  const pageCounts = new Map<string, readonly number[]>();

  function call(operation: string, method: 'GET' | 'POST', url: string, json?: unknown) {
    return callPartner({
      partner: PARTNER,
      operation,
      fetch: fetchFn,
      method,
      url,
      headers,
      ...(json === undefined ? {} : { json }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
  }

  function own(product: PrintProduct) {
    invariant(
      product.partner === PARTNER && PRODUCTS.some(candidate => candidate.id === product.id),
      `gelato: ${product.partner} product ${product.id} is not a Gelato product`,
    );
  }

  async function validCounts(product: PrintProduct) {
    own(product);
    const known = pageCounts.get(product.id);
    if (known !== undefined) return known;
    const answer = await call('pageRules', 'GET', `${PRODUCT_API}/${encodeURIComponent(product.id)}`);
    if (isFailure(answer)) return answer;
    const read = readAnswer({ partner: PARTNER, operation: 'pageRules' }, answer, productSchema);
    if (isFailure(read)) return read;
    const counts = [...read.validPageCounts].sort((a, b) => a - b);
    pageCounts.set(product.id, counts);
    return counts;
  }

  async function pageRules(product: PrintProduct) {
    const counts = await validCounts(product);
    if (isFailure(counts)) return counts;
    let multiple = 0;
    for (let index = 1; index < counts.length; index += 1) {
      multiple = greatestCommonDivisor(multiple, (counts[index] ?? 0) - (counts[index - 1] ?? 0));
    }
    const rules: PageRules = { min: counts[0] ?? 0, max: counts.at(-1) ?? 0, multiple: multiple === 0 ? 1 : multiple };
    return rules;
  }

  /** Gelato takes only the listed counts, which can have gaps the min/max/multiple rule would let through. */
  async function checkPages(product: PrintProduct, pageCount: number) {
    const counts = await validCounts(product);
    if (isFailure(counts)) return counts;
    if (counts.includes(pageCount)) return true;
    const rules = await pageRules(product);
    if (isFailure(rules)) return rules;
    return PrintPageCountUnsupported({ partner: PARTNER, productId: product.id, pageCount, ...rules });
  }


  function toOrder(order: z.output<typeof orderSchema>, operation: string) {
    const status = statusSchema.safeParse(order.fulfillmentStatus);
    if (!status.success) {
      return PrintUnexpectedAnswer({ partner: PARTNER, operation, detail: `unknown fulfillmentStatus ${order.fulfillmentStatus}` });
    }
    const carrier = order.shipment?.shipmentMethodName ?? null;
    const tracking: PrintTracking[] = (order.shipment?.packages ?? []).flatMap(parcel =>
      trackingOf(parcel.trackingCode, parcel.trackingUrl, carrier),
    );
    const result: PrintOrder = {
      partner: PARTNER,
      id: order.id,
      reference: order.orderReferenceId ?? null,
      status: STATUSES[status.data],
      partnerStatus: order.fulfillmentStatus,
      tracking,
    };
    return result;
  }

  async function getOrder(id: string) {
    const answer = await call('getOrder', 'GET', `${ORDER_API}/${encodeURIComponent(id)}`);
    if (isFailure(answer)) return answer;
    const order = readAnswer({ partner: PARTNER, operation: 'getOrder' }, answer, orderSchema, id);
    if (isFailure(order)) return order;
    return toOrder(order, 'getOrder');
  }

  return {
    partner: PARTNER,

    /** Every book this client prints: three sizes, soft and hard cover. */
    listProducts(): readonly PrintProduct[] {
      return PRODUCTS;
    },

    findProduct(choice: { readonly size: BookSize; readonly binding: BookBinding }): PrintProduct {
      return gelatoProduct(choice.size, choice.binding);
    },

    /** Inside page counts the product accepts, from Gelato's `validPageCounts`. */
    pageRules,

    /** The cover spread for `pageCount` inside pages, from Gelato's `cover-dimensions`. */
    async coverDimensions(product: PrintProduct, pageCount: number) {
      const valid = parse(printProductSchema, product);
      if (isFailure(valid)) return valid;
      const fits = await checkPages(product, pageCount);
      if (isFailure(fits)) return fits;
      const answer = await call(
        'coverDimensions',
        'GET',
        `${PRODUCT_API}/${encodeURIComponent(product.id)}/cover-dimensions?pageCount=${pageCount}`,
      );
      if (isFailure(answer)) return answer;
      const read = readAnswer({ partner: PARTNER, operation: 'coverDimensions' }, answer, coverSchema);
      if (isFailure(read)) return read;
      const parts = 'products' in read ? read.products[0] : read;
      const back = box(parts.contentBackSize);
      const spine = box(parts.spineSize);
      const front = box(parts.contentFrontSize);
      const every = Object.values(parts).filter(part => typeof part === 'object');
      // The parts are placed on the spread; the outer edge mirrors the back panel's offset.
      const width = Math.max(...every.map(part => part.left + part.width), front.x + front.width + back.x);
      const height = Math.max(...every.map(part => part.top + part.height), front.y + front.height + front.y);
      const dimensions: CoverDimensions = {
        pageCount,
        width,
        height,
        back,
        spine,
        front,
        bleed: back.x,
        safeMargin: SAFE_MARGIN,
      };
      return dimensions;
    },

    /** Print and shipping prices for one address (`/v4/orders:quote`). */
    async quote(input: QuoteInput) {
      const valid = parse(quoteInputSchema, input);
      if (isFailure(valid)) return valid;
      own(valid.product);
      const fits = await checkPages(valid.product, valid.pageCount);
      if (isFailure(fits)) return fits;
      const quoteId = `quote-${crypto.randomUUID()}`;
      const answer = await call('quote', 'POST', `${ORDER_API}:quote`, {
        orderReferenceId: quoteId,
        customerReferenceId: options.customerReference ?? quoteId,
        currency: valid.currency,
        allowMultipleQuotes: false,
        recipient: gelatoAddress(valid.address),
        products: [
          { itemReferenceId: 'book', productUid: valid.product.id, pageCount: valid.pageCount, quantity: valid.quantity },
        ],
      });
      if (isFailure(answer)) return answer;
      const read = readAnswer({ partner: PARTNER, operation: 'quote' }, answer, quoteSchema);
      if (isFailure(read)) return read;
      const [offer] = read.quotes;
      const methods: ShippingMethod[] = [];
      for (const method of offer.shipmentMethods) {
        const price = partnerMoney({ partner: PARTNER, operation: 'quote' }, method.price, method.currency);
        if (isFailure(price)) return price;
        methods.push({
          id: method.shipmentMethodUid,
          name: method.name,
          price,
          minDays: method.minDeliveryDays ?? null,
          maxDays: method.maxDeliveryDays ?? null,
        });
      }
      methods.sort((a, b) => a.price.compareTo(b.price));
      const [printed] = offer.products;
      const print = partnerMoney({ partner: PARTNER, operation: 'quote' }, printed.price, printed.currency);
      if (isFailure(print)) return print;
      const quote: PrintQuote = {
        partner: PARTNER,
        productId: valid.product.id,
        pageCount: valid.pageCount,
        quantity: valid.quantity,
        print,
        shippingMethods: methods,
      };
      return quote;
    },

    /** Creates an order, or a draft (`draft: true`) that Gelato never prints or charges. */
    async createOrder(input: CreateOrderInput) {
      const valid = parse(createOrderInputSchema, input);
      if (isFailure(valid)) return valid;
      own(valid.product);
      invariant(valid.files.layout === 'single-pdf', 'gelato: Gelato prints a photo book from one PDF (cover spread first)');
      const fits = await checkPages(valid.product, valid.pageCount);
      if (isFailure(fits)) return fits;
      const answer = await call('createOrder', 'POST', ORDER_API, {
        orderType: valid.draft === true ? 'draft' : 'order',
        orderReferenceId: valid.reference,
        customerReferenceId: options.customerReference ?? valid.reference,
        currency: valid.currency,
        items: [
          {
            itemReferenceId: valid.reference,
            productUid: valid.product.id,
            pageCount: valid.pageCount,
            quantity: valid.quantity,
            files: [{ type: 'default', url: valid.files.bookPdfUrl }],
          },
        ],
        ...(valid.shippingMethod === undefined ? {} : { shipmentMethodUid: valid.shippingMethod }),
        shippingAddress: gelatoAddress(valid.address),
      });
      if (isFailure(answer)) return answer;
      const order = readAnswer({ partner: PARTNER, operation: 'createOrder' }, answer, orderSchema);
      if (isFailure(order)) return order;
      return toOrder(order, 'createOrder');
    },

    getOrder,

    /** Cancels an order (possible until it is printed), then reads it back. */
    async cancelOrder(id: string) {
      const answer = await call('cancelOrder', 'POST', `${ORDER_API}/${encodeURIComponent(id)}:cancel`);
      if (isFailure(answer)) return answer;
      const done = readAnswer({ partner: PARTNER, operation: 'cancelOrder' }, answer, z.unknown(), id);
      if (isFailure(done)) return done;
      return getOrder(id);
    },

    /** Checks the shared-secret header configured in `options.webhook`. */
    verifyWebhook(webhook: PrintWebhook) {
      invariant(options.webhook !== undefined, 'gelato: pass options.webhook to verify webhooks');
      const received = webhook.headers.get(options.webhook.header);
      // A promise like Lulu's check (which hashes with crypto.subtle), so both clients are called the same way.
      if (received === null || received === '') {
        return Promise.resolve(PrintWebhookUnverified({ partner: PARTNER, reason: 'missing' }));
      }
      if (!sameSecret(received, options.webhook.secret)) {
        return Promise.resolve(PrintWebhookUnverified({ partner: PARTNER, reason: 'mismatch' }));
      }
      return Promise.resolve(true as const);
    },

    /**
     * Reads a verified `order_status_updated` or `order_item_tracking_code_updated` webhook. A
     * tracking-code event reports the order as `shipped`. Subscribe to these two events only.
     */
    parseWebhook(body: string) {
      const payload = readBody({ partner: PARTNER, operation: 'parseWebhook' }, readJson(body), webhookSchema);
      if (isFailure(payload)) return payload;
      if (payload.event === 'order_item_tracking_code_updated') {
        const update: PrintOrderUpdate = {
          partner: PARTNER,
          event: payload.event,
          id: payload.orderId,
          reference: payload.orderReferenceId ?? null,
          status: 'shipped',
          partnerStatus: 'shipped',
          tracking: trackingOf(payload.trackingCode, payload.trackingUrl, payload.shipmentMethodName ?? null),
        };
        return update;
      }
      const order = toOrder(
        {
          id: payload.orderId,
          orderReferenceId: payload.orderReferenceId,
          fulfillmentStatus: payload.fulfillmentStatus,
          shipment: null,
        },
        'parseWebhook',
      );
      if (isFailure(order)) return order;
      const tracking = (payload.items ?? []).flatMap(item =>
        (item.fulfillments ?? []).flatMap(fulfillment =>
          trackingOf(fulfillment.trackingCode, fulfillment.trackingUrl, fulfillment.shipmentMethodName ?? null),
        ),
      );
      const update: PrintOrderUpdate = { ...order, tracking, event: payload.event };
      return update;
    },
  };
}

export type GelatoClient = ReturnType<typeof gelato>;

function box(part: z.output<typeof boxSchema>): CoverBox {
  return { x: part.left, y: part.top, width: part.width, height: part.height };
}

function trackingOf(code: string | null | undefined, url: string | null | undefined, carrier: string | null): PrintTracking[] {
  if ((code ?? '') === '' && (url ?? '') === '') return [];
  return [{ code: code ?? null, url: url ?? null, carrier }];
}

function greatestCommonDivisor(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}
