---
'@arki/journal': patch
---

Type errors name their fix. A command that writes an event missing from its `writes` list now fails with `add <Event> to this command's writes list` (the new `UndeclaredWrite` type). Passing a transaction to `drain` or `worker` fails with a message that names law 5. `isJournalError(error, code)` narrows the error, so inside the branch `error.code` is that code; `JournalError` takes the code as an optional type parameter.

no demo impact: compile-time messages and narrowing only; runtime behaviour is unchanged.
