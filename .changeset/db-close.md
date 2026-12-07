---
'@arki/db': patch
---

Added `closeDb(db)` to `@arki/db` and `@arki/db/init`: it closes the connection pool behind a database that `createDb`, `initDb`, `initDbWithOptions` or the `initDb` builder built. A second call is a no-op. It works on node-postgres and Bun SQL pools; a PGlite database is refused at compile time (it closes through `initDbRuntimeLocal`'s `close`).

The builder's `.create(...).db` and the Dot `db()` unit's `db` service now keep Drizzle's `$client: pg.Pool` in their type, as Drizzle's own `drizzle()` returns it. Before, the type hid it, so apps read it with `Reflect.get` to close the pool. The Dot unit's dispose now closes through `closeDb`.

Docs: README "Close the pool: `closeDb`" and "Public imports", agent guide task "Close a database's pool", `llms.txt`.
no demo impact: no demo closes a database by hand.
