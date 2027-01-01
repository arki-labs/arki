---
'@arki/expr': patch
---

`parse` and `parseEquation` throw `ExprTypeError` (a `TypeError`, code `ARKI_EXPR_E002`) for a text that is not a string. `EXPR_ERROR_CODES`, `ExprErrorCode` and `ExprTypeError` are exported from the root. The internal arity checks of STANDARDIZE and MEDIAN use `invariant`. Type-test files no longer ship in `dist` or the tarball. AGENTS.md tags the laws the types hold, proven in `src/laws.test-d.ts`.

no demo impact: the same conditions throw, and a non-string text is still a `TypeError`; only the code and packaging changed.
