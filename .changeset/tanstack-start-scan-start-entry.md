---
'@arki/tanstack-start': patch
---

`fleetVite()` now adds `src/start.ts` to the browser dependency scan. TanStack Start scans only `entry-client` and `router` for the browser, but `start.ts` runs there too. What it imports (`@arki/date/tanstack` in every fleet app) was found only when the first page loaded it. Vite then rebuilt its deps and reloaded the page, and pages loading in that window failed: "does not provide an export named 'default'" or "Failed to fetch dynamically imported module". Vite merges the entry with the framework's list; an app without the file is not affected.

no docs impact: README `fleetVite()` row updated in this change. no demo impact: demos pick up the scan entry with no change.
