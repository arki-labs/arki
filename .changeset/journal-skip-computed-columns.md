---
'@arki/journal': patch
---

An entity's row update no longer writes the columns the database computes (`generatedAlwaysAs`, an `ALWAYS` identity). The store writes back the row it read, which carries them, and Postgres refuses any value for such a column ("can only be updated to DEFAULT", SQLSTATE 428C9): one generated column on an entity table, such as a full-text `tsvector`, made every later write of that entity fail. The database now recomputes the column from the new row.

no docs impact: internal to the store, no API change. no demo impact: no demo table has a generated column.
