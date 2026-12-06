---
'@arki/tanstack-start': patch
---

`registerStaleChunkReload()` (also turned on by `registerPwa()`) now calls `preventDefault()` on the `vite:preloadError` it recovers from with a reload. Before, Vite still threw the load error into the app, so error reporting filed an issue for every stale tab after a deploy. Errors it does not recover from (offline, or a second failure within 10 seconds) still throw.

no docs impact: docs do not describe the event handling.
no demo impact: no demo shows this.
