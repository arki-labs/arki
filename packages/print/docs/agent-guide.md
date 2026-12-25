# @arki/print for agents

Read this before changing code that prints books. The [README](../README.md) is the long overview.

## The model

- A **client** is one partner account: `gelato({ apiKey })` or `lulu({ environment, clientKey, clientSecret, contactEmail })`. Both have the same methods and take the same inputs.
- A **product** (`PrintProduct`) is one book a partner prints: a size family (`square`, `landscape`, `portrait`), a binding, the partner's id, the trim, bleed and safe margin in mm, and the file layout it prints from.
- **Page rules** say which inside page counts pass. **Cover dimensions** place the back, spine and front on the cover spread for one page count.
- An **order** has the partner's id, your reference, one shared status and the partner's own status word.

## Task map

### Price a book

1. `client.findProduct({ size, binding })`.
2. `await client.pageRules(product)`; pad the book to pass it.
3. `await client.quote({ product, pageCount, quantity, address, currency })`; show `print` plus the chosen `shippingMethods[i].price`.

### Render the files

1. `product.trim`, `product.bleed` and `product.safeMargin` size the inside pages.
2. `await client.coverDimensions(product, pageCount)` sizes and places the cover.
3. `product.fileLayout` says whether to make one PDF (`single-pdf`) or a cover and an interior PDF (`cover-and-interior`).

### Place and follow an order

1. `await client.createOrder({ ..., reference, files })`. Use `draft: true` on Gelato, or a sandbox Lulu client, to test.
2. Store `order.id` with your reference.
3. On a webhook: `await client.verifyWebhook({ headers, body })`, then `client.parseWebhook(body)`.

### Fall back to the other partner

See the README section "Falling back from Gelato to Lulu". Never fall back after `print.uncertain`.

## Rules that bite

- Pass the raw webhook body text. Re-serialized JSON breaks Lulu's signature.
- Gelato does not sign webhooks; configure a secret header in its dashboard and pass it as `webhook`.
- Lulu has no drafts. Test on the sandbox; `draft: true` on production throws.
- Lulu's print price comes in the Lulu account's currency even when you ask for another.

## Errors

| Code | Meaning |
| --- | --- |
| `print.rejected` | The partner refused; `retryable` for 429 and 5xx. |
| `print.uncertain` | No answer read; the partner may have acted. |
| `print.unexpected_answer` | An answer or status this package does not know. |
| `print.order_not_found` | No order with that id. |
| `print.page_count_unsupported` | The page count fails the product's page rules. |
| `print.webhook_unverified` | Missing or wrong webhook signature or secret. |

## Verify

```sh
bun run typecheck && bun run lint && bun run test && bun run test:runtimes
```
