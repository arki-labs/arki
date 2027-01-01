---
'@arki/http': patch
---

Every plain throw now has a stable code. New codes: `ARKI_HTTP_E015` (Web Crypto returned a value of the wrong shape), `E016` (a webhook option out of range), `E017` (a custom webhook scheme returned an invalid result) and `E018` (`FETCH_ALLOW_HOSTS` set in production). A JSON Schema that is not plain JSON now throws `E013`. New exports: `HttpTypeError`, a `TypeError` with `code`, `remediation` and `docsUrl`, and `HttpErrorCode`, the union of `HTTP_ERROR_CODES`. The same calls throw under the same conditions, and `instanceof TypeError` stays true. Two internal checks now use `invariant` from `@arki/failure`.

no demo impact: same throw conditions and classes; only codes were added.
