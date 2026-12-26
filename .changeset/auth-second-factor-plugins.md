---
'@arki/auth': patch
---

Added `secondFactorPlugins({ issuer, codePage, allowPasswordless })` to `@arki/auth/pg` and `@arki/auth/sqlite`: the engine's `twoFactor` plugin plus a gate. The engine alone challenges only the password sign-in; the gate also challenges the magic link and OAuth callbacks (`/callback/:id`, `/oauth2/callback/:providerId`), sending the browser to `codePage` with only the pending cookie, and `/two-factor/disable` needs a current TOTP code. Needs a `TwoFactor` table and a `twoFactorEnabled` user column. `@arki/auth/testing` adds `authenticatorCode(totpURI)`, the current code for a test to send.

no demo impact: the demos do not use a second factor.
