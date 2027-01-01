---
'@arki/date': patch
---

Every error `@arki/date` throws now has a stable code. New exports: `DATE_ERROR_CODES` (25 codes, `ARKI_DATE_E001` to `ARKI_DATE_E025`), the `DateErrorCode` union, `DateError` (a `RangeError`) and `DateTypeError` (a `TypeError`). Each error carries `code` and `remediation`, and its message starts with the code. The same calls throw under the same conditions, and `instanceof RangeError` / `instanceof TypeError` stay true. Errors that Temporal itself throws (month 13, an unknown zone) have no code. The agent guide lists every code.

no demo impact: same throw conditions and classes; only the message gains a code prefix.
