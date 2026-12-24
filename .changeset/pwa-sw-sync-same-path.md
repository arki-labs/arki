---
'@arki/tanstack-start': patch
---

The PWA build no longer fails with `ENOENT … copyfile service-worker.js.map` on the current TanStack Start and Nitro. Their Nitro build now uses `.output/public` as its output folder, so the built service worker is already where it is served. The sync step now leaves it in place instead of copying the file onto itself.

no docs impact: the README does not describe the build output folders, and the plugin options do not change.
no demo impact: the demos do not build a PWA.
