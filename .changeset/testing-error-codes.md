---
'@arki/testing': patch
---

Every error `@arki/testing` throws now has a stable code. New exports from the root: `TESTING_ERROR_CODES` (27 codes, `ARKI_TESTING_E001` to `ARKI_TESTING_E027`), the `TestingErrorCode` union, `TestingError` (an `Error`) and `TestingTypeError` (a `TypeError`). Each error carries `code` and `remediation`, and its message starts with the code. `UnscorableError` is now a `TestingError` with code `ARKI_TESTING_E018`. The same calls throw under the same conditions, and `instanceof Error`, `instanceof TypeError` and `instanceof UnscorableError` stay true. Old word markers such as `OLLAMA_NOT_RUNNING` stay in the message. The agent guide lists every code.

no demo impact: same throw conditions and classes; only the message gains a code prefix.
