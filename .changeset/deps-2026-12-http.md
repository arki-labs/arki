---
'@arki/http': patch
---

Runs on hono 5. Raw handler mounts and RPC mounts now go through hono's `hono/mount` middleware, since hono 5 removed `app.mount()`. Routing and request rewriting behave as before.

no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
no demo impact: demos pick up the new versions from the catalog.
