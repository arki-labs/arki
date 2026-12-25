---
'@arki/auth': minor
---

`createAuth` `on` takes six new observers: `memberAdded`, `memberRoleChanged`, `memberRemoved`, `invitationSent`, `invitationAccepted` and `invitationCancelled`. The engine calls them after it has made the change. A throwing observer is logged and the response stays. The member events carry the member only, because the engine does not say who acted.
