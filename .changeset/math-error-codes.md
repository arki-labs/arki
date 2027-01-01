---
'@arki/math': patch
---

Every error `@arki/math` throws now has a stable code. Wrong runtime types throw `MathTypeError`, a `TypeError` with a `code` (`ARKI_MATH_E012` to `E016`, in `MATH_TYPE_ERROR_CODES` and `MATH_ERROR_CODES`) and a `remediation`. The same calls throw as before, with the same messages, and `instanceof TypeError` still holds. An internal check in the triangle solver now uses `invariant` from `@arki/failure`.

no demo impact: the same calls throw the same messages; only a code is added.
