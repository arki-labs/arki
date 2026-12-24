---
'@arki/testing': patch
---

Each e2e worker process now gets its own database. The name used Playwright's `parallelIndex`, a slot that a replacement worker reuses after a failed test. The replacement often started before the old worker had dropped its database, so it failed with `database "w<N>_<run>" already exists`, and every later worker in that slot failed the same way. One real failure could turn into hundreds. The name now uses `workerIndex`, which is unique for each worker process in a run.

no docs impact: the README does not name the per-worker database.
no demo impact: no demo runs the e2e fixtures.
