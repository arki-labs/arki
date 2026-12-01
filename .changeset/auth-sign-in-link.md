---
"@arki/auth": minor
---

Add `auth.signInLink({ email, callbackURL? })`: a one-time magic link that signs in as an existing user, handed back instead of mailed. For operator tools such as Foreman's "impersonate". The engine's own magic-link endpoint mints it, so it is hashed at rest, works once and expires like a mailed link. Returns `null` (and creates no user) when no user has the address; needs the `magicLink` method.
