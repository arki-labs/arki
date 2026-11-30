---
"@arki/auth": patch
---

Add `on.beforeWorkspaceDelete` and `on.beforeTeamDelete`. They run before the engine deletes a workspace or one of its teams, once it has checked that the caller may, and get the engine's ids as strings. The engine deletes a workspace in several steps outside one transaction, so an app row that still pointed into it (a `restrict` foreign key) failed the last step and left the workspace with no members. Erase what the app keeps in the workspace in these hooks; a throw stops the delete before anything is deleted.

no demo impact: the demos make no workspaces.
