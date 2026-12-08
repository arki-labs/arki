---
'@arki/auth': minor
---

The integration tester's `onSetup` and `onUserCreate` hooks may now return the users as stored. An app that creates test users by signing them up through its auth system does not choose their ids; the auth system does. `onSetup` returns the `TesterUsers` it stored and `onUserCreate` returns the `TestUser` it stored, and the tester then uses those users (and their ids) for `getUser()`, `asUser()`, `asModerator()`, `asAdmin()`, `createUser()` and the callers they build. A hook that returns nothing keeps the users it was given, so existing testers work unchanged.

no docs impact: no doc page covers the tester hooks; their JSDoc says what to return. no demo impact: no demo uses the integration tester.
