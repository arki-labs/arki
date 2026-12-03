---
'@arki/tanstack-start': patch
---

`fleetVite()` now gives each dev-server port its own prebuilt-deps folder, `node_modules/.vite/port-<port>`. Before, a second `vite dev` of the same app (an e2e stack on another port) shared `node_modules/.vite` with the first. Whichever server re-optimized rewrote the chunks the other was still serving, and the browser loaded two copies of a library. With two copies of TanStack Query, the auth UI threw "No QueryClient set" under a provider that was there. An app that sets its own `cacheDir` keeps it. The first `vite dev` after the upgrade prebuilds its deps once into the new folder.

no docs impact: README `fleetVite()` row updated in this change. no demo impact: demos start one dev server each.
