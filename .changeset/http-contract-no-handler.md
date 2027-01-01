---
'@arki/http': patch
---

A route or SSE contract with a `handler` field no longer compiles. A contract is plain data: bind the handler with `routes().bind(contract, handler)`. This is a type-only change; no code in the repo put a handler in a contract.

no demo impact: type-only; no runtime change.
