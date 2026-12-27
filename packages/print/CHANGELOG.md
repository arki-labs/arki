# @arki/print

## 0.1.0

### Minor Changes

- 8be9ca5: New package `@arki/print`: print-on-demand photo books through Gelato (`@arki/print/gelato`) and Lulu (`@arki/print/lulu`). Both clients have the same methods: `listProducts`, `findProduct`, `pageRules`, `coverDimensions`, `quote`, `createOrder`, `getOrder`, `cancelOrder`, `verifyWebhook` and `parseWebhook`. Every partner status maps onto `created | in_production | shipped | delivered | cancelled | failed`. Inputs go through Zod schemas (`@arki/print/zod`), failures through `@arki/failure`, prices through `@arki/money`.

  docs: README (sizes, file layouts, fallback notes, limits), `llms.txt`, `docs/agent-guide.md`, `AGENTS.md`.
  no demo impact: no demo prints books.

## Unreleased

- First version: Gelato and Lulu clients with one shared shape (products, page rules, cover dimensions, quote, create, get and cancel order, webhook verify and parse) and one shared order status list.
