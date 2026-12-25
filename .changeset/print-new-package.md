---
'@arki/print': minor
---

New package `@arki/print`: print-on-demand photo books through Gelato (`@arki/print/gelato`) and Lulu (`@arki/print/lulu`). Both clients have the same methods: `listProducts`, `findProduct`, `pageRules`, `coverDimensions`, `quote`, `createOrder`, `getOrder`, `cancelOrder`, `verifyWebhook` and `parseWebhook`. Every partner status maps onto `created | in_production | shipped | delivered | cancelled | failed`. Inputs go through Zod schemas (`@arki/print/zod`), failures through `@arki/failure`, prices through `@arki/money`.

docs: README (sizes, file layouts, fallback notes, limits), `llms.txt`, `docs/agent-guide.md`, `AGENTS.md`.
no demo impact: no demo prints books.
