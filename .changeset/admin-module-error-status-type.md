---
'@arki/admin': minor
---

`moduleError` now refuses a literal status outside 400 to 599 at compile time (`200`, `600`, `409.5`). A plain `number` and a generic wrapper still compile, and the runtime check (`ARKI_ADMIN_E014`) stays. AGENTS.md law 3 is tagged *(types)* and `src/laws.test-d.ts` proves it. See `docs/upgrades/0.3.5-to-0.4.0.md`.

no demo impact: a type change only; every caller in the repo already passes a status from 400 to 599.
