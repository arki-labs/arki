---
'@arki/lock': patch
---

A failed case of the store contract in `@arki/lock/testing` (`storeContract`, `chaos`, `replicaCases`) now throws `LockError` with code `contract` (`ARKI_LOCK_E008`) instead of a plain `Error`. The message is unchanged after the code. `LockErrorCode` gains `'contract'`. The laws the types hold are proven in `src/laws.test-d.ts`.

no demo impact: only the store test kit changes; no lock behaviour changes.
