---
'@arki/offline': minor
---

New entry `@arki/offline/server` (node, bun, deno). The server-only idempotency code moved out of `@arki/offline/orpc` into it: `idempotency`, `idempotencyKeys`, `createIdempotencyTable`, `IdempotencyRepository`, `SqliteIdempotencyRepository` and their types (`IdempotencyStore`, `IdempotentContext`, `IdempotencyKeysTable`, `SqliteIdempotencyKeysTable`, `IdempotencyDatabase`, `SqliteIdempotencyDatabase`). `@arki/offline/orpc` now exports only browser-safe code (`offlineSafe`, `idempotencyKeyId`, the store failures, `queueRpcClient`) and has one build for every runtime instead of a node and a browser one. No alias is left behind.

Breaking: change imports of the moved names from `@arki/offline/orpc` to `@arki/offline/server`. See `docs/upgrades/0.4-to-0.5.md`.

no demo impact: no demo imports the moved names.
