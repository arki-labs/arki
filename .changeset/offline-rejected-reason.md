---
'@arki/offline': minor
---

A write the server refuses with a 4xx (other than 401) is dead-lettered with `lastError: { code: 'REJECTED', message }`, where `message` is the server's own reason. Before, the reason was dropped and `lastError` stayed empty, so an app could not tell the person why a write was refused. `QueueErrorCode` gains `'REJECTED'`; an exhaustive `switch` over it needs the new case.

no docs impact: README troubleshooting line updated in this change
no demo impact: no demo reads lastError
