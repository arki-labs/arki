---
'@arki/contracts': patch
---

A Web Crypto provider that breaks its protocol now has a stable code. `create()` still returns `UnexpectedDefect`. Its private `cause` is now a `ContractsError` (still a `TypeError`) with `ARKI_CONTRACTS_E011`: another buffer returned, a detached buffer, no usable entropy within the sampling budget, or no UUID v4 from `randomUUID`. A random draw outside an id generation is an internal check (`invariant`, `ARKI_FAILURE_E008`).

no demo impact: the same calls return the same failures; only the private cause gained a code.
