---
'@arki/journal': patch
---

Every `JournalError` code (`CONFLICT`, `NO_ROW` and the 32 others) is now in the package's `errors.json`, with what happened, what to do next and the test that checks it. The text of each code is written once: the error message and the index read the same entry. `JournalErrorCode` is now inferred from that entry list, so it cannot drift from the messages.

no demo impact: the codes and the message text are unchanged.
