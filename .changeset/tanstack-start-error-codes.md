---
'@arki/tanstack-start': patch
---

The oRPC helpers now throw a `TanstackStartError` (still a `TypeError`) with a stable code: `ARKI_TANSTACK_START_E001` for a client that lacks a procedure of the contract, `E002` for a request rpc that lacks the called procedure, `E003` for an async `apply`. `TANSTACK_START_ERROR_CODES` and the class come from the root entry. The message now starts with the code. AGENTS.md tags the laws the types hold, proven in `src/laws.test-d.ts`.

no demo impact: the same conditions throw; only the error class, code and message prefix are new.
