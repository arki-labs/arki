---
'@arki/native-ui': patch
---

Every misuse now throws a `NativeUiError` with a stable code (`ARKI_NATIVE_UI_E001` to `E003`) and a remediation. It is still a `RangeError`. `NATIVE_UI_ERROR_CODES` lists the codes. It is exported from the root and from `lib/colors`.

no demo impact: the same inputs throw as before; only the error class and message prefix are new.
