---
"@arki/auth": patch
---

Add the `sendInvitation(invitation)` binding: it tells the invited person about a workspace invitation. It gets the invitation's id (for the app's accept link), the invited address, the role, the workspace, the inviter and the expiry, on every invite and every re-send. Before this, invitations were made and nobody was told. New type: `WorkspaceInvitation`. Docs: reference § Workspaces.
