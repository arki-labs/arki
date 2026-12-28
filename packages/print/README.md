# @arki/print

> Print photo books with Gelato or Lulu through one client API.

Order printed photo books from Gelato or Lulu with the same code. Each partner has its own client, and every client has the same methods: products, page rules, cover sizes, quotes, orders, order status, cancel and webhooks. Use it when you sell photo books and want to switch partners, or fall back from one to the other, without changing your code.

Partners: **Gelato** (`@arki/print/gelato`) and **Lulu** (`@arki/print/lulu`). Each method returns its value or a typed failure. Money comes back as `Money` from `@arki/money`.

## Install

```sh
bun add @arki/print
# npm install @arki/print
```

Set your credentials in the environment: `GELATO_API_KEY` for Gelato, and `LULU_SANDBOX_CLIENT_KEY` and `LULU_SANDBOX_CLIENT_SECRET` for the Lulu sandbox.

## Quick start

This creates a draft order on Gelato. A draft is never printed or charged.

```ts skip="calls the live Gelato API and needs GELATO_API_KEY"
import { isFailure } from '@arki/failure';
import { gelato } from '@arki/print/gelato';

const apiKey = process.env.GELATO_API_KEY;
if (!apiKey) throw new Error('Set GELATO_API_KEY');

const print = gelato({ apiKey });
const book = print.findProduct({ size: 'square', binding: 'hardcover' });

const rules = await print.pageRules(book);
if (isFailure(rules)) throw new Error(rules.message);

const address = {
  firstName: 'Ana',
  lastName: 'Pop',
  line1: 'Strada Exemplu 1',
  city: 'Bucuresti',
  postCode: '010011',
  country: 'RO',
  email: 'ana@example.com',
  phone: '+40 712 345 678',
};

const quote = await print.quote({ product: book, pageCount: rules.min, quantity: 1, address, currency: 'EUR' });
if (isFailure(quote)) throw new Error(quote.message);

const order = await print.createOrder({
  product: book,
  pageCount: rules.min,
  quantity: 1,
  files: { layout: 'single-pdf', bookPdfUrl: 'https://files.example.com/book.pdf' },
  address,
  reference: 'order-123',
  shippingMethod: quote.shippingMethods[0]?.id,
  currency: 'EUR',
  draft: true, // Gelato keeps a draft and never prints or charges it
});
if (isFailure(order)) throw new Error(order.message);

console.log(order.id, order.status); // the partner's order id and 'created'
```

## When not to use this

- Flat prints, posters, cards or apparel: this package knows photo books only.
- An app that wants the partner's own SDK types. These clients return one shared shape and drop partner-only fields.
- Paying the partner. Gelato bills the account; Lulu jobs wait `UNPAID` unless the account has a card on file. Charging the buyer is the app's job (`@arki/payments`).

## Runtime support

Runs on Node, Bun and Deno. It uses only web-standard `fetch`, `crypto.subtle`, `TextEncoder` and `btoa`.

## Common tasks

Use Lulu instead of Gelato. The methods are the same; only the client and its files layout differ (`cover-and-interior`, see [File layouts](#file-layouts)):

```ts skip="calls the live Lulu sandbox and needs its keys"
import { lulu } from '@arki/print/lulu';

const print = lulu({
  environment: 'sandbox',
  clientKey: process.env.LULU_SANDBOX_CLIENT_KEY ?? '',
  clientSecret: process.env.LULU_SANDBOX_CLIENT_SECRET ?? '',
  contactEmail: 'shop@example.com', // Lulu writes here about print job problems
});
const book = print.findProduct({ size: 'square', binding: 'softcover' });
console.log(book.id);
```

`quote` returns the shipping methods cheapest first. If you leave `shippingMethod` out of `createOrder`, Gelato picks its default method and Lulu uses `MAIL`.

To follow an order, use the webhooks below, or call `getOrder(id)`. To fall back to the other partner, see [Falling back from Gelato to Lulu](#falling-back-from-gelato-to-lulu).


## The methods

Every client (`gelato(...)`, `lulu(...)`) has these:

| Method | What it does |
| --- | --- |
| `listProducts()` | The six books the client prints: square, landscape and portrait, each soft and hard cover. |
| `findProduct({ size, binding })` | One of those books. |
| `pageRules(product)` | `{ min, max, multiple }` inside pages. Gelato reads them live (`validPageCounts`); Lulu's come from its spec sheet. |
| `coverDimensions(product, pageCount)` | The full cover spread in mm: `width`, `height`, the `back`, `spine` and `front` boxes, `bleed` and `safeMargin`. |
| `quote({ product, pageCount, quantity, address, currency })` | The print price and every shipping method with its price, cheapest first. |
| `createOrder({ product, pageCount, quantity, files, address, reference, shippingMethod?, currency, draft? })` | Places the order and returns it with its shared status. |
| `getOrder(id)` / `cancelOrder(id)` | Reads or cancels an order by the partner's id (`PrintOrder.id`). |
| `verifyWebhook({ headers, body })` | `true`, or `PrintWebhookUnverified`. Pass the raw body text. |
| `parseWebhook(body)` | The order update: shared status, the partner's own status word and tracking. |

Shared order statuses: `created | in_production | shipped | delivered | cancelled | failed`.

| Shared | Gelato `fulfillmentStatus` | Lulu print-job status |
| --- | --- | --- |
| `created` | `created`, `uploading`, `draft`, `pending_approval`, `not_connected`, `on_hold` | `CREATED`, `UNPAID`, `PAYMENT_IN_PROGRESS`, `PRODUCTION_DELAYED`, `PRODUCTION_READY` |
| `in_production` | `passed`, `printed` | `IN_PRODUCTION` |
| `shipped` | `shipped`, `in_transit` (and every `order_item_tracking_code_updated` event) | `SHIPPED` |
| `delivered` | `delivered` | `DELIVERED` (only some carriers report it) |
| `cancelled` | `canceled` | `CANCELED` |
| `failed` | `failed`, `returned` | `REJECTED`, `ERROR` |

A status the table does not list is returned as `PrintUnexpectedAnswer`, never guessed.

## Sizes

All lengths are millimetres. "Trim" is the finished inside page, before bleed.

| Size | Gelato trim | Lulu trim | Lulu product (`pod_package_id`) |
| --- | --- | --- | --- |
| square | 210 × 210 | 215.9 × 215.9 (8.5 × 8.5 in) | `0850X0850.FC.PRE.{PB,CW}.080CW444.MXX` |
| landscape | 280 × 210 | 279.4 × 215.9 (11 × 8.5 in) | `1100X0850.FC.PRE.{PB,CW}.080CW444.MXX` |
| portrait | 210 × 280 | 215.9 × 279.4 (8.5 × 11 in) | `0850X1100.FC.PRE.{PB,CW}.080CW444.MXX` |

Lulu books are full colour, premium quality, 80# coated white paper and a matte cover; `PB` is softcover (perfect bound) and `CW` hardcover (casewrap). Gelato books are 170 gsm silk inside pages with a matt-laminated cover.

| | Gelato | Lulu softcover | Lulu hardcover |
| --- | --- | --- | --- |
| Inside pages | live from Gelato (`validPageCounts`) | 32–800 (landscape 32–250), even | 24–334, even (Lulu prints to 800; see Limits) |
| Inside bleed | 4 | 3.175 (0.125 in) | 3.175 |
| Inside safe margin | 10 | 12.7 (0.5 in) | 12.7 |
| Cover | live from Gelato (`cover-dimensions`) | width and height from Lulu; spine `pages / 444 + 0.06 in` | width and height from Lulu; spine from Lulu's casewrap table |
| Files | one PDF (`single-pdf`) | cover PDF + interior PDF (`cover-and-interior`) | same |

The size is a family, not exact millimetres: the same book design renders at Gelato's or Lulu's sizes from `PrintProduct.trim`, `bleed` and `coverDimensions`.

### File layouts

`PrintProduct.fileLayout` says which `files` an order takes:

- **`single-pdf`** (Gelato): one PDF. Page 1 is the cover spread (back, spine, front). Page 2 and the last page are blank endpapers. The inside pages sit between them, one per PDF page.
- **`cover-and-interior`** (Lulu): a cover spread PDF and an interior PDF of single pages, the first page on the right.

Passing the other layout throws: it is a caller bug, not a partner answer.

## Falling back from Gelato to Lulu

1. Try Gelato. On `PrintRejected` with `retryable: false`, or an order that later reports `failed`, render the same design again at Lulu's sizes (`lulu.findProduct` with the same `size` and `binding`, then `lulu.coverDimensions`).
2. Pad the page count to Lulu's `pageRules`. Lulu's minimums are higher than most picture books (24 hardcover, 32 softcover).
3. Call `lulu.createOrder` with the same `reference`, `address` and `quantity`, and `files` in the `cover-and-interior` layout.
4. Never fall back after `PrintUncertain`: the first partner may have taken the order. Look it up first (`getOrder`), or wait for its webhook.
5. Prices differ per partner and Lulu answers in its own account currency. Quote again before charging a different amount.

## Webhooks

- **Lulu** signs every webhook: `Lulu-HMAC-SHA256` is HMAC-SHA256 of the raw body keyed with the client secret. Lulu's docs do not say hex or base64, so `verifyWebhook` accepts either encoding of the one correct digest. Subscribe to `PRINT_JOB_STATUS_CHANGED` (`POST /webhooks/`).
- **Gelato** does not sign webhooks. In the dashboard (Developer → Webhooks) add an authorization header with a long random value, and pass the same `{ header, secret }` as `gelato({ webhook })`. Subscribe to `order_status_updated` and `order_item_tracking_code_updated` only; other events are returned as `PrintUnexpectedAnswer`.

Always verify before parsing, with the body exactly as it arrived.

## Failure behaviour

Misuse is a bug and throws `FailureError`. Expected outcomes are returned as failure values: check them with `isFailure`.

| Failure (import name) | Code | When | What to do |
| --- | --- | --- | --- |
| `InvalidInput` (`@arki/failure`) | `invalid_input` | An input broke its schema (address, URL, currency, page count). No call was made. | Fix the input. |
| `PrintPageCountUnsupported` | `print.page_count_unsupported` | The product does not take that many pages. No call was made. | Pad to `pageRules`. |
| `PrintRejected` | `print.rejected` | The partner refused (HTTP ≥ 400). `retryable` for 429 and 5xx. | Retry later, or fix the request or account. |
| `PrintUncertain` | `print.uncertain` | Timeout or network fault. The partner may have acted. | Look the order up before trying again. |
| `PrintUnexpectedAnswer` | `print.unexpected_answer` | An answer, webhook or status this package cannot read. | Update the client to the partner's current shape. |
| `PrintOrderNotFound` | `print.order_not_found` | No order with that id (404). | Pass `PrintOrder.id`, not your reference. |
| `PrintWebhookUnverified` | `print.webhook_unverified` | Signature or secret header missing or wrong. | Answer 401; check the configured secret. |

Misuse that throws: a product from the other partner, files in the other layout, `draft: true` on a production Lulu client, `verifyWebhook` on a Gelato client without `webhook`.

## Limits

Status: Gelato is not verified against a live account. Lulu is tested against its sandbox.

- **Gelato product ids are not confirmed against a live account.** They follow Gelato's documented `productUid` pattern. If Gelato refuses one, copy the right id from Gelato's catalog (`POST /v3/catalogs/{catalogUid}/products:search`).
- **Gelato inside bleed (4 mm) and safe margin (10 mm)** are written here, not read from Gelato. Check them against a template downloaded from the Gelato dashboard.
- **Gelato `pageCount`** is sent as the number of inside pages, endpapers and cover excluded, as the dashboard counts them.
- **Gelato cover answer shape**: Gelato's docs and its published client types disagree on whether the cover parts are wrapped in `products: [...]`. Both shapes are read.
- **Lulu hardcover stops at 334 pages** in this client, because Lulu's casewrap spine table is only encoded that far. Lulu itself prints to 800.
- **Lulu hardcover cover boxes** are derived: Lulu returns the total width and height; the spine comes from Lulu's table and the remaining width is split evenly into the wrap on each side. Use Lulu's `/validate-cover/` once per new layout.
- **Lulu `shipping-options`** answered `cost_excl_tax` as a JSON number in the sandbox (2026-12-25) while its spec says a decimal string; both are read.
- **Lulu currency**: `quote` asks shipping prices in the requested currency, but the print price comes in the Lulu account's currency.
- Prices exclude tax. Shipping days are business days, from dispatch (Gelato) or production start (Lulu).

## Public imports

| Import | Contents |
| --- | --- |
| `@arki/print` | Shared types (`PrintProduct`, `PrintOrder`, `CoverDimensions`, …), `printOrderStatuses`, `bookSizes`, `bookBindings`, `printPartners`, the failures and the `PrintClient` union type. |
| `@arki/print/gelato` | `gelato(options)`. |
| `@arki/print/lulu` | `lulu(options)`. |
| `@arki/print/zod` | Zod schemas for every input (`printAddressSchema`, `quoteInputSchema`, `createOrderInputSchema`, …). |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map and the rules.
- [llms.txt](llms.txt): the short index for agents.
- [CHANGELOG](CHANGELOG.md): what changed in each version.

## Support

Report a bug or ask a question in the [Arki issue tracker](https://github.com/arki-labs/arki/issues). Include the partner (Gelato or Lulu), the method and the failure `code`.
