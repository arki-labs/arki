---
'@arki/pubsub': minor
---

`publish`, `subscribe` and `publishIn` refuse at compile time a literal channel that is empty or holds an ASCII character outside `[a-z0-9_]` (`'Orders'`, `'orders-changed'`, `` `orders:${id}` ``). Such a channel always returned `pubsub.invalid_channel`. A `string` channel, a template with a valid fixed part and a generic wrapper still compile and are checked at run time. The types now hold part of law 3. See the last section of `docs/upgrades/0.4.0-to-0.5.0.md`.

no demo impact: valid channels compile and behave as before; only a channel that always failed stops compiling.
