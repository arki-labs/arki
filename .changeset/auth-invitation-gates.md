---
"@arki/auth": patch
---

Add two workspace events an app can refuse with: `on.beforeInvitationCreate` (before an invitation is made, not on a re-send) and `on.beforeInvitationAccept` (before an invited person joins). Each returns a failure to refuse; the engine stops and the client gets the failure's status, code and message. A refused join leaves the invitation open. Use them for a limit the app keeps, such as paid seats; the engine's endpoints cannot be called past them.

docs: `docs/reference.md` lists both events.
no demo impact: no demo invites people to a workspace.
