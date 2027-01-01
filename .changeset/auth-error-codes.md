---
'@arki/auth': patch
---

Every error `@arki/auth` throws now has a stable code. The plain errors became `AuthError` with seven new codes: `ARKI_AUTH_E012` (unknown policy name), `E013` (unexpected engine answer to an id-token sign-in), `E014` to `E017` (testing helpers: tester not ready, unknown seed table, failed test assertion, failed e2e session setup) and `E018` (magic-link sign-in on a client without the plugin). The same conditions throw, with the same messages. A session without a user id in the `sessionCreated` observer now uses the existing `E004`, and an internal check in `keyed` uses `invariant` from `@arki/failure`. `assertValidId` on a non-string now throws `AuthError` instead of `TypeError`.

no demo impact: the same calls throw the same messages; only a code is added.
