---
"@arki/auth": minor
---

A new workspace starts with no teams. The engine's default team (named after the workspace, with its creator on it) is no longer made; create teams with `/organization/create-team`. The last team of a workspace can now be deleted too (the engine refused before). Breaking for an app that relied on that team being there.
