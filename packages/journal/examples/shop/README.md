# The example shop's journal

A small shop written for the `/journal` page to quote: orders that are placed, paid and cancelled, an email after
payment, two read tables, a webhook, and a refund workflow. It is real `@arki/journal` code: `bun run typecheck` checks
every file. The app never imports it, so it is not bundled, and it never runs.

One file per idea: `shop.ts` makes the journal, `order.ts` holds the events and the order, `pay-order.ts` the command,
`send-receipt.ts` the email after the commit, `journal.ts` lists what runs after a write.
