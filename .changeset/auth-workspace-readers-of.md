---
"@arki/auth": patch
---

`@arki/auth/pg/workspaces` adds `workspaceReadersOf(config, { Member, Team, TeamMember })`, the workspace read rule turned around: from each row of a registered resource to the people who can see it. A job with no session (scoring or notifying per person) LEFT JOINs `members` ON `joinOn`, selects `readerId` and ANDs `visible`; ANDing `eq(readerId, userId)` as well gives one person's rows in every organization they belong to. `workspaceReadFilter` and `workspaceReadersOf` now build on one private description of the three levels (personal, org-wide, team), so the two cannot drift. `workspaceReadFilter` builds the same SQL as before.

no docs impact beyond the README export table and `docs/reference.md`, which this change updates.
no demo impact: no demo reads workspace rows from a job.
