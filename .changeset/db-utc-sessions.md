---
"@arki/db": minor
---

Every database session `@arki/db` opens now runs in UTC: the node-postgres pools of `initDb`, `initDbWithOptions`, `createDb` and the Dot `db()` plugin (query pool and `sessionPool`), the Bun SQL clients of `@arki/db/bun` and `@arki/db/init` under Bun, and the PGlite of `initDbRuntimeLocal` and `db({ driver: 'pglite' })`.

Why: `instant(name, { withTimezone: false })` reads a stored `timestamp` as UTC, but Postgres fills `now()` into such a column in the session's zone. On a laptop set to Europe/Bucharest (PGlite follows the process `TZ`), or a server whose `TimeZone` is not UTC, every default-filled time read back two or three hours late.

How: node-postgres runs `SET TIME ZONE 'UTC'` on each new connection through pg-pool's `verify` hook (poolers such as PgBouncer track and replay it; a caller's own `verify` still runs after the pin). Bun SQL sends `TimeZone=UTC` as a startup parameter. PGlite runs the `SET` once it is ready. New export `pinSessionToUtc(pglite)` from `@arki/db/runtime-local` pins a PGlite you open yourself.

Breaking (0.x minor): raw SQL that relied on the server's zone (`now()::text`, `date_trunc('day', now())`, `timestamptz::timestamp`) now sees UTC. Set the zone per transaction with `SET LOCAL TIME ZONE '...'`, or in your own `verify` hook, if you need another one. No data or migration change.

Docs: README `instant` section notes the UTC session. No demo impact: demos read and write through `instant` columns, which already assume UTC.
