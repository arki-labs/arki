---
'@arki/fs': minor
---

`fileStorage` refuses a Drizzle transaction at compile time, so law 5 is held by the types. `FilesDb` from `@arki/fs/pg` and `@arki/fs/sqlite` gains an optional `rollback?` field whose type is a message; a transaction's `rollback()` method cannot match it. The root database still fits with no change.

Upgrade: docs/upgrades/0.4.0-to-0.5.0.md
no demo impact: every demo passes the root database to fileStorage.
