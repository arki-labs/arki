---
'@arki/journal': minor
---

`initJournal` reads the app's database type from a value instead of type arguments. `initJournal.tx<AppTx>().db<AppDb>().create({ tables, meta })` is gone: write `initJournal({ tables, meta, db })`, where `db` is the database, a function that returns it (such as `getDb`), or the Dot handle `database.provides.db`. The journal reads it for its type only and never calls or opens it. Effects get that type as `ctx.db`, and `tx` everywhere is its Drizzle transaction type. Without `db`, the journal keeps the structural `DbHandle` and `RootDb` types as before.

Upgrade: docs/upgrades/0.6.2-to-0.7.0.md
