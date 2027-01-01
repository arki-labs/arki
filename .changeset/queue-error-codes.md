---
'@arki/queue': patch
---

Every error the queue throws now has a stable code and a remediation. A bad connection URL or pg-boss schema name throws `QueueConfigError` (`ARKI_QUEUE_E021` to `ARKI_QUEUE_E025`). A middleware that breaks the `next()` protocol throws `QueueMiddlewareError` (`ARKI_QUEUE_E026` to `ARKI_QUEUE_E028`). A keyed outbox write whose conflicting row vanished throws `OUTBOX_E008`. Each class extends `Error`, and the same conditions throw as before.

no demo impact: the same conditions throw; only the error class and its code are new.
