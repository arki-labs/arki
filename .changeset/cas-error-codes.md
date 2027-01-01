---
'@arki/cas': patch
---

The internal checks in `factor`, `exactRoots`, `derivative` and `derivation` now use `invariant` from `@arki/failure`. If one ever fails, it throws a `FailureError` with the stable code `ARKI_FAILURE_E008` instead of a plain `Error`. No input should reach them. `AGENTS.md` now marks the laws the types hold, and `src/laws.test-d.ts` proves them. The tarball leaves out the type tests.

no demo impact: no input reaches these checks, so no result and no error a caller sees changes.
