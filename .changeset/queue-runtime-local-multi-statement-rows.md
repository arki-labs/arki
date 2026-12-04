---
'@arki/queue': patch
---

The runtime-local (PGlite) queue returns the rows of every statement in a multi-statement query to pg-boss, not only the first statement's. pg-boss 12.39 runs its maintenance as one transaction (`BEGIN; lock; batch; COMMIT`) and reads its result row from among all the rows. With only `BEGIN`'s empty rows, every maintenance pass failed with "maintenance batch returned no result row" and crashed the process.

no demo impact: no demo runs a queue long enough for a maintenance pass.
