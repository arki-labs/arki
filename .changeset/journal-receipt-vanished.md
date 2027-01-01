---
'@arki/journal': minor
---

A run with an idempotency key whose receipt a `pruneReceipts` removed while the run claimed the key now returns `ReceiptVanished` (`journal.receipt_vanished`, status 409) instead of throwing `ARKI_FAILURE_E008`. The command wrote nothing, and running it again with the same key succeeds. `ReceiptVanished` is in `COMMAND_FAILURES`, so `CommandFailure` includes it; it is exported from the root and from `@arki/journal/contract`. See `docs/upgrades/0.6.2-to-0.7.0.md`.

no demo impact: only a keyed repeat that races a receipt prune sees it, and it now gets a failure it can retry instead of a throw.
