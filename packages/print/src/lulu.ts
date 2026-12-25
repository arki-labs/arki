/**
 * Lulu Print API client (https://api.lulu.com/docs/). One `lulu()` per account and environment;
 * the sandbox (`https://api.sandbox.lulu.com`) is the test mode: its print jobs are never printed.
 *
 * Products, page limits and bleed come from Lulu's product spec sheet
 * (`lulu-print-api-spec-sheet.xlsx`, read 2026-12-25) and use the dotted `pod_package_id` format that
 * replaces the 27-character one on 2027-02-01.
 */
import { z } from 'zod';

import { invariant, isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import type {
  BookBinding,
  BookSize,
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
import { bookBindings, bookSizes } from './types.js';
import { PrintPageCountUnsupported, PrintUnexpectedAnswer, PrintWebhookUnverified } from './failures.js';
import { callPartner, readAnswer, readBody, readJson } from './http.js';
import { hmacSha256, sameSecret, toBase64, toHex } from './signature.js';
import { createOrderInputSchema, printProductSchema, quoteInputSchema } from './zod.js';

const PARTNER = 'lulu';

const BASE_URLS = {
  sandbox: 'https://api.sandbox.lulu.com',
  production: 'https://api.lulu.com',
} as const;

const INCH = 25.4;
/** Lulu: 0.125 in bleed on every outer edge of an inside page. */
const BLEED = 0.125 * INCH;
/** Lulu: keep inside-page content 0.5 in from the trim. */
const INTERIOR_SAFE_MARGIN = 0.5 * INCH;
/** Lulu: keep cover content 0.25 in inside the trim; a casewrap cover 0.75 in from the file edge. */
const COVER_SAFE_MARGIN = 0.25 * INCH;
const CASEWRAP_SAFE_FROM_EDGE = 0.75 * INCH;

type LuluBook = { readonly trimInches: readonly [number, number]; readonly sku: string };

/** Full colour, premium, 80# coated white, matte cover. `PB` perfect bound, `CW` casewrap. */
const BOOKS = {
  square: { trimInches: [8.5, 8.5], sku: '0850X0850' },
  landscape: { trimInches: [11, 8.5], sku: '1100X0850' },
  portrait: { trimInches: [8.5, 11], sku: '0850X1100' },
} as const satisfies Record<BookSize, LuluBook>;

const BINDING_SKU = { softcover: 'PB', hardcover: 'CW' } as const satisfies Record<BookBinding, string>;

/**
 * Inside pages per product, from the spec sheet. Lulu prints casewrap up to 800 pages; this client
 * stops at 334 because Lulu's casewrap spine table is only encoded that far (see `casewrapSpineInches`).
 */
const PAGE_RULES = {
  square: { softcover: { min: 32, max: 800, multiple: 2 }, hardcover: { min: 24, max: 334, multiple: 2 } },
  landscape: { softcover: { min: 32, max: 250, multiple: 2 }, hardcover: { min: 24, max: 334, multiple: 2 } },
  portrait: { softcover: { min: 32, max: 800, multiple: 2 }, hardcover: { min: 24, max: 334, multiple: 2 } },
} as const satisfies Record<BookSize, Record<BookBinding, PageRules>>;

/** Inches to millimetres, to 0.01 mm (finer than any printer cuts). */
function millimetres(inches: number): number {
  return Math.round(inches * INCH * 100) / 100;
}

function luluProduct(size: BookSize, binding: BookBinding) {
  const book = BOOKS[size];
  const product: PrintProduct = {
    partner: PARTNER,
    id: `${book.sku}.FC.PRE.${BINDING_SKU[binding]}.080CW444.MXX`,
    size,
    binding,
    trim: { width: millimetres(book.trimInches[0]), height: millimetres(book.trimInches[1]) },
    bleed: BLEED,
    safeMargin: INTERIOR_SAFE_MARGIN,
    fileLayout: 'cover-and-interior',
  };
  return product;
}

const PRODUCTS: readonly PrintProduct[] = bookSizes.flatMap(size => bookBindings.map(binding => luluProduct(size, binding)));

/**
 * Casewrap spine width in inches from Lulu's table ("How is spine width calculated?"). Each row is
 * the highest page count it covers.
 */
const CASEWRAP_SPINE: readonly (readonly [maxPages: number, inches: number])[] = [
  [84, 0.25],
  [140, 0.5],
  [168, 0.625],
  [194, 0.6875],
  [222, 0.75],
  [250, 0.8125],
  [278, 0.875],
  [306, 0.9375],
  [334, 1],
];

function spineInches(binding: BookBinding, pageCount: number): number {
  // Perfect bound: pages / 444 + 0.06 in, for 444-PPI paper (Lulu, "How is spine width calculated?").
  if (binding === 'softcover') return pageCount / 444 + 0.06;
  const row = CASEWRAP_SPINE.find(([maxPages]) => pageCount <= maxPages);
  invariant(row, `no casewrap spine width for ${pageCount} pages; pageRules caps hardcover at 334`);
  return row[1];
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });

const shippingOptionsSchema = z.array(
  z.object({
    level: z.string(),
    carrier_service_name: z.string().nullish(),
    // The spec says a decimal string; the sandbox answered a JSON number (2026-12-25). Both are read.
    cost_excl_tax: amountSchema,
    currency: z.string(),
    is_active: z.boolean().optional(),
    total_days_min: z.number().nullish(),
    total_days_max: z.number().nullish(),
  }),
);

/** One line item is sent, so one line cost comes back. */
const costSchema = z.object({
  currency: z.string(),
  line_item_costs: z.tuple([z.object({ total_cost_excl_tax: amountSchema })]),
});

const coverSchema = z.object({ width: amountSchema, height: amountSchema, unit: z.literal('mm') });

const lineItemSchema = z.object({
  status: z.object({
    name: z.string(),
    messages: z
      .object({
        tracking_id: z.string().nullish(),
        tracking_urls: z.array(z.string()).nullish(),
        carrier_name: z.string().nullish(),
      })
      .nullish(),
  }),
});

const printJobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  external_id: z.string().nullish(),
  status: z.object({ name: z.string() }),
  line_items: z.array(lineItemSchema),
});

const webhookSchema = z.object({ topic: z.literal('PRINT_JOB_STATUS_CHANGED'), data: printJobSchema });

/** Every print-job status Lulu documents. */
const LULU_STATUSES = [
  'CREATED',
  'UNPAID',
  'PAYMENT_IN_PROGRESS',
  'PRODUCTION_DELAYED',
  'PRODUCTION_READY',
  'IN_PRODUCTION',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
  'REJECTED',
  'ERROR',
] as const;

/** Lulu's statuses onto the shared list. `DELIVERED` is only sent by some carriers. */
const STATUSES = {
  CREATED: 'created',
  UNPAID: 'created',
  PAYMENT_IN_PROGRESS: 'created',
  PRODUCTION_DELAYED: 'created',
  PRODUCTION_READY: 'created',
  IN_PRODUCTION: 'in_production',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELED: 'cancelled',
  REJECTED: 'failed',
  ERROR: 'failed',
} as const satisfies Record<(typeof LULU_STATUSES)[number], PrintOrderStatus>;

const statusSchema = z.enum(LULU_STATUSES);

export type LuluOptions = {
  /** `sandbox` is the test mode: print jobs there are never printed or charged. */
  readonly environment: 'sandbox' | 'production';
  /** Client key from the Lulu developer portal (API Keys page). */
  readonly clientKey: string;
  /** Client secret. It also signs webhooks (`Lulu-HMAC-SHA256`). */
  readonly clientSecret: string;
  /** Lulu writes here about a print job's problems. Use a shop or developer address, not the buyer's. */
  readonly contactEmail: string;
  /** For tests. Default `globalThis.fetch`. */
  readonly fetch?: FetchFn;
  /** Longest wait for one Lulu answer, in milliseconds. Default 30 000. */
  readonly timeoutMs?: number;
};


function lineItems(product: PrintProduct, pageCount: number, quantity: number) {
  return [{ pod_package_id: product.id, page_count: pageCount, quantity }];
}

function luluAddress(address: PrintAddress) {
  return {
    name: `${address.firstName} ${address.lastName}`,
    ...(address.company === undefined ? {} : { organization: address.company }),
    street1: address.line1,
    ...(address.line2 === undefined ? {} : { street2: address.line2 }),
    city: address.city,
    ...(address.state === undefined ? {} : { state_code: address.state }),
    country_code: address.country,
    postcode: address.postCode,
    phone_number: address.phone,
    email: address.email,
  };
}

/**
 * @example
 * const print = lulu({ environment: 'sandbox', clientKey, clientSecret, contactEmail: 'books@app.dev' });
 * const book = print.findProduct({ size: 'square', binding: 'hardcover' });
 */
export function lulu(options: LuluOptions) {
  invariant(options.clientKey.trim() !== '', 'lulu: clientKey is empty');
  invariant(options.clientSecret.trim() !== '', 'lulu: clientSecret is empty');
  const baseUrl = BASE_URLS[options.environment];
  const fetchFn = options.fetch ?? globalThis.fetch;
  let token: { readonly value: string; readonly expiresAt: number } | undefined;

  function call(operation: string, method: 'GET' | 'POST' | 'PUT', path: string, headers: Record<string, string>, json?: unknown) {
    return callPartner({
      partner: PARTNER,
      operation,
      fetch: fetchFn,
      method,
      url: `${baseUrl}${path}`,
      headers,
      ...(json === undefined ? {} : { json }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
  }

  /** An OAuth token (client credentials), reused until a minute before it expires. */
  async function bearer() {
    if (token !== undefined && token.expiresAt > Date.now()) return { Authorization: `Bearer ${token.value}` };
    const answer = await callPartner({
      partner: PARTNER,
      operation: 'token',
      fetch: fetchFn,
      method: 'POST',
      url: `${baseUrl}/auth/realms/glasstree/protocol/openid-connect/token`,
      headers: { Authorization: `Basic ${btoa(`${options.clientKey}:${options.clientSecret}`)}` },
      form: new URLSearchParams({ grant_type: 'client_credentials' }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    if (isFailure(answer)) return answer;
    const read = readAnswer({ partner: PARTNER, operation: 'token' }, answer, tokenSchema);
    if (isFailure(read)) return read;
    token = { value: read.access_token, expiresAt: Date.now() + (read.expires_in - 60) * 1000 };
    return { Authorization: `Bearer ${token.value}` };
  }

  async function authorized(operation: string, method: 'GET' | 'POST' | 'PUT', path: string, json?: unknown) {
    const headers = await bearer();
    if (isFailure(headers)) return headers;
    return call(operation, method, path, headers, json);
  }

  function rulesOf(product: PrintProduct): PageRules {
    const own = PRODUCTS.find(candidate => candidate.id === product.id);
    invariant(product.partner === PARTNER && own !== undefined, `lulu: ${product.partner} product ${product.id} is not a Lulu product`);
    return PAGE_RULES[own.size][own.binding];
  }

  function checkPages(product: PrintProduct, pageCount: number) {
    const rules = rulesOf(product);
    const fits = pageCount >= rules.min && pageCount <= rules.max && pageCount % rules.multiple === 0;
    if (fits) return rules;
    return PrintPageCountUnsupported({ partner: PARTNER, productId: product.id, pageCount, ...rules });
  }



  function toOrder(job: z.output<typeof printJobSchema>, operation: string) {
    const status = statusSchema.safeParse(job.status.name);
    if (!status.success) {
      return PrintUnexpectedAnswer({ partner: PARTNER, operation, detail: `unknown print-job status ${job.status.name}` });
    }
    const tracking: PrintTracking[] = job.line_items.flatMap(item => {
      const messages = item.status.messages;
      const code = messages?.tracking_id ?? null;
      const url = messages?.tracking_urls?.[0] ?? null;
      if (code === null && url === null) return [];
      return [{ code, url, carrier: messages?.carrier_name ?? null }];
    });
    const order: PrintOrder = {
      partner: PARTNER,
      id: String(job.id),
      reference: job.external_id ?? null,
      status: STATUSES[status.data],
      partnerStatus: job.status.name,
      tracking,
    };
    return order;
  }

  async function getOrder(id: string) {
    const answer = await authorized('getOrder', 'GET', `/print-jobs/${encodeURIComponent(id)}/`);
    if (isFailure(answer)) return answer;
    const job = readAnswer({ partner: PARTNER, operation: 'getOrder' }, answer, printJobSchema, id);
    if (isFailure(job)) return job;
    return toOrder(job, 'getOrder');
  }

  return {
    partner: PARTNER,

    /** Every book this client prints: three sizes, soft and hard cover. */
    listProducts(): readonly PrintProduct[] {
      return PRODUCTS;
    },

    findProduct(choice: { readonly size: BookSize; readonly binding: BookBinding }): PrintProduct {
      return luluProduct(choice.size, choice.binding);
    },

    /** Inside page counts the product accepts. */
    pageRules(product: PrintProduct) {
      // A promise like Gelato's (which reads them live), so both clients are called and fail the same way.
      return new Promise<PageRules>(resolve => resolve(rulesOf(product)));
    },

    /**
     * The cover spread for `pageCount` inside pages. Width and height come from Lulu
     * (`/cover-dimensions/`); the spine comes from Lulu's published spine formula and table, and the
     * rest of the width is split evenly into the outer bleed or wrap.
     */
    async coverDimensions(product: PrintProduct, pageCount: number) {
      const valid = parse(printProductSchema, product);
      if (isFailure(valid)) return valid;
      const fits = checkPages(product, pageCount);
      if (isFailure(fits)) return fits;
      const answer = await authorized('coverDimensions', 'POST', '/cover-dimensions/', {
        pod_package_id: product.id,
        interior_page_count: pageCount,
        unit: 'mm',
      });
      if (isFailure(answer)) return answer;
      const size = readAnswer({ partner: PARTNER, operation: 'coverDimensions' }, answer, coverSchema);
      if (isFailure(size)) return size;
      const width = Number(size.width);
      const height = Number(size.height);
      const spine = spineInches(product.binding, pageCount) * INCH;
      const outer = (width - spine - 2 * product.trim.width) / 2;
      const top = (height - product.trim.height) / 2;
      const panel = { y: top, width: product.trim.width, height: product.trim.height };
      const safeMargin =
        product.binding === 'hardcover' ? Math.max(COVER_SAFE_MARGIN, CASEWRAP_SAFE_FROM_EDGE - outer) : COVER_SAFE_MARGIN;
      const dimensions: CoverDimensions = {
        pageCount,
        width,
        height,
        back: { x: outer, ...panel },
        spine: { x: outer + product.trim.width, y: top, width: spine, height: product.trim.height },
        front: { x: outer + product.trim.width + spine, ...panel },
        bleed: outer,
        safeMargin,
      };
      return dimensions;
    },

    /**
     * Print price (`/print-job-cost-calculations/`) and every active shipping level
     * (`/shipping-options/`) for one address. Lulu answers the print price in its own currency.
     */
    async quote(input: QuoteInput) {
      const valid = parse(quoteInputSchema, input);
      if (isFailure(valid)) return valid;
      const fits = checkPages(valid.product, valid.pageCount);
      if (isFailure(fits)) return fits;
      const items = lineItems(valid.product, valid.pageCount, valid.quantity);
      const address = luluAddress(valid.address);
      const optionsAnswer = await authorized('quote', 'POST', '/shipping-options/', {
        currency: valid.currency,
        line_items: items,
        shipping_address: {
          name: address.name,
          street1: address.street1,
          ...(address.street2 === undefined ? {} : { street2: address.street2 }),
          city: address.city,
          ...(address.state_code === undefined ? {} : { state: address.state_code }),
          country: address.country_code,
          postcode: address.postcode,
          phone_number: address.phone_number,
        },
      });
      if (isFailure(optionsAnswer)) return optionsAnswer;
      const shipping = readAnswer({ partner: PARTNER, operation: 'quote' }, optionsAnswer, shippingOptionsSchema);
      if (isFailure(shipping)) return shipping;
      const methods: ShippingMethod[] = [];
      for (const option of shipping) {
        if (option.is_active === false) continue;
        const price = partnerMoney({ partner: PARTNER, operation: 'quote' }, option.cost_excl_tax, option.currency);
        if (isFailure(price)) return price;
        methods.push({
          id: option.level,
          name: option.carrier_service_name ?? option.level,
          price,
          minDays: option.total_days_min ?? null,
          maxDays: option.total_days_max ?? null,
        });
      }
      methods.sort((a, b) => a.price.compareTo(b.price));
      const cheapest = methods[0];
      if (cheapest === undefined) {
        return PrintUnexpectedAnswer({ partner: PARTNER, operation: 'quote', detail: `no shipping level to ${valid.address.country}` });
      }
      const costAnswer = await authorized('quote', 'POST', '/print-job-cost-calculations/', {
        line_items: items,
        shipping_address: address,
        shipping_option: cheapest.id,
      });
      if (isFailure(costAnswer)) return costAnswer;
      const cost = readAnswer({ partner: PARTNER, operation: 'quote' }, costAnswer, costSchema);
      if (isFailure(cost)) return cost;
      const print = partnerMoney(
        { partner: PARTNER, operation: 'quote' },
        cost.line_item_costs[0].total_cost_excl_tax,
        cost.currency,
      );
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

    /**
     * Creates a print job. On the sandbox it is never printed. On production it waits `UNPAID` until
     * paid in the Lulu portal, unless the account has a card on file.
     */
    async createOrder(input: CreateOrderInput) {
      const valid = parse(createOrderInputSchema, input);
      if (isFailure(valid)) return valid;
      invariant(
        valid.draft !== true || options.environment === 'sandbox',
        'lulu: draft orders exist only on the sandbox; create this client with environment: "sandbox"',
      );
      invariant(valid.files.layout === 'cover-and-interior', 'lulu: Lulu prints from a cover PDF and an interior PDF');
      const fits = checkPages(valid.product, valid.pageCount);
      if (isFailure(fits)) return fits;
      const answer = await authorized('createOrder', 'POST', '/print-jobs/', {
        contact_email: options.contactEmail,
        external_id: valid.reference,
        line_items: [
          {
            external_id: valid.reference,
            title: valid.reference,
            quantity: valid.quantity,
            printable_normalization: {
              pod_package_id: valid.product.id,
              cover: { source_url: valid.files.coverPdfUrl },
              interior: { source_url: valid.files.interiorPdfUrl },
            },
          },
        ],
        shipping_address: luluAddress(valid.address),
        shipping_level: valid.shippingMethod ?? 'MAIL',
      });
      if (isFailure(answer)) return answer;
      const job = readAnswer({ partner: PARTNER, operation: 'createOrder' }, answer, printJobSchema);
      if (isFailure(job)) return job;
      return toOrder(job, 'createOrder');
    },

    getOrder,

    /** Cancels a print job (possible while it is unpaid or delayed), then reads it back. */
    async cancelOrder(id: string) {
      const answer = await authorized('cancelOrder', 'PUT', `/print-jobs/${encodeURIComponent(id)}/status/`, {
        name: 'CANCELED',
      });
      if (isFailure(answer)) return answer;
      const status = readAnswer({ partner: PARTNER, operation: 'cancelOrder' }, answer, z.object({ name: z.string() }), id);
      if (isFailure(status)) return status;
      return getOrder(id);
    },

    /**
     * Checks `Lulu-HMAC-SHA256`: HMAC-SHA256 of the raw body keyed with the client secret. Lulu's docs
     * do not say hex or base64, so both encodings of the one correct digest are accepted.
     */
    async verifyWebhook(webhook: PrintWebhook) {
      const received = webhook.headers.get('Lulu-HMAC-SHA256')?.trim();
      if (received === undefined || received === '') return PrintWebhookUnverified({ partner: PARTNER, reason: 'missing' });
      const digest = await hmacSha256(options.clientSecret, webhook.body);
      const matches = sameSecret(received.toLowerCase(), toHex(digest)) || sameSecret(received, toBase64(digest));
      if (!matches) return PrintWebhookUnverified({ partner: PARTNER, reason: 'mismatch' });
      return true;
    },

    /** Reads a verified `PRINT_JOB_STATUS_CHANGED` webhook. Call `verifyWebhook` first. */
    parseWebhook(body: string) {
      const json = readJson(body);
      const payload = readBody({ partner: PARTNER, operation: 'parseWebhook' }, json, webhookSchema);
      if (isFailure(payload)) return payload;
      const order = toOrder(payload.data, 'parseWebhook');
      if (isFailure(order)) return order;
      const update: PrintOrderUpdate = { ...order, event: payload.topic };
      return update;
    },
  };
}

export type LuluClient = ReturnType<typeof lulu>;
