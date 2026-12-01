---
"@arki/env": patch
---

The default validation error now says `not set` for a variable that has no value (or an empty one, while `emptyStringAsUndefined` is on), instead of the schema's `Invalid input: expected string, received undefined`. A variable with a wrong value keeps the schema's own message. `formatIssues` is unchanged; a custom `onValidationError` still receives the raw issues.

no docs impact: the README and agent guide do not quote the error text.
no demo impact: no demo shows a failing env.
