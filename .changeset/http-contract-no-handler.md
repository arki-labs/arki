---
'@arki/http': minor
---

A route or SSE contract with a `handler` field no longer compiles. A contract is plain data: bind the handler with `routes().bind(contract, handler)`. This is a type-only break; no code in the repo put a handler in a contract. See `docs/upgrades/0.6.1-to-0.7.0.md`.

no demo impact: type-only; no runtime change.
