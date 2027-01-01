---
'@arki/live': minor
---

`LiveReceipt` is a branded string that only `liveReceipts().of` makes. A `receipts` object that returns the raw transaction id no longer compiles, so the types now hold law 9 for the hub's receipts. Frames still type `txids` as `string[]`, and `awaitTxId` now takes a plain `string`, so code that reads or compares receipts keeps compiling. See `docs/upgrades/0.3.3-to-0.4.0.md`.

no demo impact: receipts are made and sent the same way; only a hand-made receipts object stops compiling.
