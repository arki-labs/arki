---
'@arki/tanstack-start': patch
---

`fleetVite()` now copies every line the dev server prints to `.local/dev-<port>.log` in the app folder, without colours and with local times. A browser error such as "Failed to fetch dynamically imported module" is often explained by a line the server printed a moment before ("optimized dependencies changed. reloading"), which the terminal has scrolled away by the time someone looks. Each line is written at once, so a crash keeps its last words; a restart adds to the file, which starts over past 10 MB. `vite build` writes no log.

no docs impact: README `fleetVite()` row updated in this change. no demo impact: demos read no log file.
