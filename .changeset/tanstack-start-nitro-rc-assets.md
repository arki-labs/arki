---
'@arki/tanstack-start': minor
---

`fleetVite()` no longer installs a Nitro module, and its return type is now `Plugin` (was `Plugin & { nitro: NitroModule }`). Nitro 3.0.261103-rc does the module's job itself: it serves the client `assets/` folder as its own public-asset base and answers a missing file there with a 404 and `Cache-Control: no-store`, so a missing chunk is still never cached as a 404 for a year. The old module also made every build fail on that Nitro, because it registered `.output/public/assets` as a public-asset source inside the output folder Nitro clears. Needs `nitro` 3.0.261103-rc or later.

no docs impact: the guide never described the module; the source comment that did is gone with it.
no demo impact: no demo builds a TanStack Start app.
