---
'@arki/db': patch
---

`createDb` takes an optional `pool` (`min`, `max`, `idleTimeoutMillis`, `connectionTimeoutMillis`, the timeouts) that overrides the `DB_POOL_*` and timeout env vars for that one database. Use it for a second pool that must stay under a role's `CONNECTION LIMIT` without changing the app-wide pool size.

Docs: README "Initialize a database from environment".
no demo impact: no demo opens a second pool.
