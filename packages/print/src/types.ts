/**
 * The shared shape of every print partner. Each list is one `as const` array; every type here is
 * declared once and the partner clients (`@arki/print/gelato`, `@arki/print/lulu`) return it.
 * Lengths are millimetres everywhere.
 */
import type { Money } from '@arki/money';

/** The `fetch` a client sends with. Tests and proxies pass their own. */
export type FetchFn = typeof globalThis.fetch;

/** The print partners this package has a client for. */
export const printPartners = ['gelato', 'lulu'] as const;
export type PrintPartner = (typeof printPartners)[number];

/** Book shape. The exact millimetres differ per partner; see `PrintProduct.trim`. */
export const bookSizes = ['square', 'landscape', 'portrait'] as const;
export type BookSize = (typeof bookSizes)[number];

export const bookBindings = ['hardcover', 'softcover'] as const;
export type BookBinding = (typeof bookBindings)[number];

/**
 * One order status for every partner. Each client maps its partner's own statuses onto this list;
 * `PrintOrder.partnerStatus` keeps the partner's word.
 */
export const printOrderStatuses = ['created', 'in_production', 'shipped', 'delivered', 'cancelled', 'failed'] as const;
export type PrintOrderStatus = (typeof printOrderStatuses)[number];

/**
 * The files an order prints from. The product decides which form it takes (`PrintProduct.fileLayout`):
 * - `single-pdf` (Gelato): one PDF. Page 1 is the cover spread (back, spine, front), page 2 and the
 *   last page are blank endpapers, and the inside pages sit between them.
 * - `cover-and-interior` (Lulu): a cover spread PDF and an interior PDF of single pages.
 *
 * Every URL must be publicly readable by the partner until the order is in production.
 */
export type PrintFiles =
  | { readonly layout: 'single-pdf'; readonly bookPdfUrl: string }
  | { readonly layout: 'cover-and-interior'; readonly coverPdfUrl: string; readonly interiorPdfUrl: string };
export type PrintFileLayout = PrintFiles['layout'];

/** A book a partner prints, with the measures a renderer needs for the inside pages. */
export type PrintProduct = {
  readonly partner: PrintPartner;
  /** The partner's own product id: Gelato `productUid`, Lulu `pod_package_id`. */
  readonly id: string;
  readonly size: BookSize;
  readonly binding: BookBinding;
  /** Finished inside page, before bleed. */
  readonly trim: { readonly width: number; readonly height: number };
  /** Extra picture past each outer trim edge of an inside page. */
  readonly bleed: number;
  /** Keep text and faces this far inside each trim edge of an inside page. */
  readonly safeMargin: number;
  readonly fileLayout: PrintFileLayout;
};

/** Which inside page counts a product accepts: `min <= n <= max` and `n % multiple === 0`. */
export type PageRules = {
  readonly min: number;
  readonly max: number;
  readonly multiple: number;
};

/** A box on the cover spread, measured from its top-left corner (bleed included). */
export type CoverBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/**
 * The full cover spread for one page count: back on the left, spine in the middle, front on the
 * right. `width` and `height` are the whole file, bleed or hardcover wrap included.
 */
export type CoverDimensions = {
  readonly pageCount: number;
  readonly width: number;
  readonly height: number;
  readonly back: CoverBox;
  readonly spine: CoverBox;
  readonly front: CoverBox;
  /** Picture past the back and front boxes on the outer edges: bleed, or the wrap of a hardcover. */
  readonly bleed: number;
  /** Keep text this far inside the back and front boxes. */
  readonly safeMargin: number;
};

/** Where a book ships. `phone` is required: carriers ask for it. */
export type PrintAddress = {
  readonly firstName: string;
  readonly lastName: string;
  readonly company?: string;
  readonly line1: string;
  readonly line2?: string;
  readonly city: string;
  readonly postCode: string;
  /** State or province code. Required by some countries (US, CA, AU, MX, ES, IT and others at Lulu). */
  readonly state?: string;
  /** ISO 3166-1 alpha-2, such as `RO`. */
  readonly country: string;
  readonly email: string;
  readonly phone: string;
};

export type QuoteInput = {
  readonly product: PrintProduct;
  /** Inside pages; it must pass `pageRules`. */
  readonly pageCount: number;
  readonly quantity: number;
  readonly address: PrintAddress;
  /** ISO 4217 code the prices should come in. A partner may answer in another; each `Money` says which. */
  readonly currency: string;
};

/** One way to ship, priced for the whole quote. */
export type ShippingMethod = {
  /** Pass it back as `CreateOrderInput.shippingMethod`. */
  readonly id: string;
  readonly name: string;
  /** Excluding tax. */
  readonly price: Money;
  /** Business days from dispatch (Gelato) or from production start (Lulu); `null` when not given. */
  readonly minDays: number | null;
  readonly maxDays: number | null;
};

export type PrintQuote = {
  readonly partner: PrintPartner;
  readonly productId: string;
  readonly pageCount: number;
  readonly quantity: number;
  /** Printing all copies, excluding tax and shipping. */
  readonly print: Money;
  /** Cheapest first. */
  readonly shippingMethods: readonly ShippingMethod[];
};

export type CreateOrderInput = {
  readonly product: PrintProduct;
  readonly pageCount: number;
  readonly quantity: number;
  readonly files: PrintFiles;
  readonly address: PrintAddress;
  /** Your order id. The partner stores it and sends it back in webhooks. */
  readonly reference: string;
  /** A `ShippingMethod.id` from `quote`. Default: Gelato picks the cheapest; Lulu uses `MAIL`. */
  readonly shippingMethod?: string;
  readonly currency: string;
  /**
   * Gelato: create a draft order that is never printed or charged. Lulu has no drafts; its test mode
   * is the sandbox, so `draft: true` on a production Lulu client is refused (it throws).
   */
  readonly draft?: boolean;
};

export type PrintTracking = {
  readonly code: string | null;
  readonly url: string | null;
  readonly carrier: string | null;
};

export type PrintOrder = {
  readonly partner: PrintPartner;
  /** The partner's order id. */
  readonly id: string;
  /** Your `CreateOrderInput.reference`, when the partner returns it. */
  readonly reference: string | null;
  readonly status: PrintOrderStatus;
  /** The partner's own status word, such as `printed` or `PRODUCTION_DELAYED`. */
  readonly partnerStatus: string;
  readonly tracking: readonly PrintTracking[];
};

/** What a verified webhook says happened to an order. */
export type PrintOrderUpdate = PrintOrder & {
  /** The partner's event name, such as `order_status_updated` or `PRINT_JOB_STATUS_CHANGED`. */
  readonly event: string;
};

/** A webhook as it arrived: the raw body text (never re-serialized JSON) and the headers. */
export type PrintWebhook = {
  readonly headers: Headers;
  readonly body: string;
};
