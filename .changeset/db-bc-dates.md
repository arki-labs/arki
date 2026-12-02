---
'@arki/db': patch
---

The Postgres `instant` and `plainDate` columns now store and read BC dates. Temporal writes a year before 1 as a signed ISO year (`-000043-03-15`, counting 1 BC as year 0) and Postgres as `0044-03-15 BC`; the codec converts both ways, so 44 BC is stored as 44 BC, not one year off. Before, writing such a value failed in Postgres (SQLSTATE 22009) and reading one threw `StoredValueUnreadable`. `infinity` and malformed text are still refused.

no docs impact: README "Limits" line updated in this change. no demo impact: no demo writes BC dates.
