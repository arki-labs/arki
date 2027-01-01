---
'@arki/auth': minor
---

`auth.signInWithIdToken` returns the failure `UnexpectedEngineAnswer` (`auth.unexpected_engine_answer`, 500, data `{ status }`) instead of throwing `ARKI_AUTH_E013` when the auth engine answers in a way the package does not expect, such as the 403 a crashing `beforeUserCreate` hook causes. Its return type is now `IdTokenSession | null | UnexpectedEngineAnswer`. `AUTH_ERROR_CODES.engineResponse` (`ARKI_AUTH_E013`) is removed. The `auth.sign_in_with_id_token` span records `failure.code` for a returned failure too. See `docs/upgrades/0.10.0-to-0.11.0.md`.

no demo impact: no demo signs in with an id token.
