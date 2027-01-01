---
'@arki/db': patch
---

`listenOnPool` now throws a `DbListenError` with the stable code `ARKI_DB_LISTEN_E001` for a `retryMs` or `healthMs` that is not a positive, finite number. It is still a `RangeError`. `DB_LISTEN_ERROR_CODES`, `DbListenErrorCode` and `DbListenError` are exported from `@arki/db`, `@arki/db/errors` and `@arki/db/pg`.

A connection that dies while `LISTEN` runs no longer throws inside the listener. The start resolves to `ListenUnavailable` as before, and its private `cause` is now the error that ended the connection. A reconnect that hits it tries again, as before. The reentrancy guard of synchronous telemetry is now an `invariant` (`ARKI_FAILURE_E008`).

no demo impact: the same inputs throw or fail as before; only codes and a more useful private cause were added.
