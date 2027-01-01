---
'@arki/cas': minor
---

`ExactRoots` is a tagged union on `exact`. With `exact: true`, `numeric` is the empty tuple. With `exact: false`, `numeric` has at least one part. A result with a numeric part that says `exact: true` no longer compiles, so the types now hold law 1. Code that builds an `ExactRoots` with a plain `boolean` for `exact` must build one of the two cases; see `docs/upgrades/0.1.2-to-0.2.0.md`.

`CasErrorCode` is now derived from the new `CAS_ERROR_CODES` object, exported from `@arki/cas`. Each code has a summary, a fix and a check, so it reaches the error index. The code values did not change.

no demo impact: the runtime result is the same; only the result type is stricter.
