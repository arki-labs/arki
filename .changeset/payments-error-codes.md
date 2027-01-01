---
'@arki/payments': patch
---

The last plain throw in shipped code now has a stable code. The proration check that `allocate` returned a part now uses `invariant` from `@arki/failure`, so it throws `ARKI_FAILURE_E008` (a `FailureError`, still an `Error`). It cannot happen in correct code; the condition is the same.

no demo impact: an internal check that never fires; only its error class and code changed.
