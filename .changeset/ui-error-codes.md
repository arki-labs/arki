---
'@arki/ui': patch
---

Every plain throw now has a stable code. A compound part rendered outside its parent (`useFormField`, `useSidebar`, and the parts of `Chart`, `Carousel`, `ControlGroup` and `Timeline`) throws a `UiError` with code `ARKI_UI_E001` and a `remediation`. New subpath `@arki/ui/errors` with `UI_ERROR_CODES`, `UiErrorCode` and `UiError`. `UiError` extends `Error`. The same parts throw under the same conditions, and the message still names the missing parent. Messages now start with the code.

no demo impact: same throw conditions; only codes were added.
