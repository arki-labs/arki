---
'@arki/content-build': patch
---

Every error the package throws is now a `ContentBuildError` with a stable `code` (`ARKI_CONTENT_BUILD_E001` to `E009`) and a one-sentence `remediation`. `@arki/content-build/config` exports the class, the `CONTENT_BUILD_ERROR_CODES` registry and the `ContentBuildErrorCode` type. The messages and the conditions that throw are unchanged, and every error is still an `Error`. `AGENTS.md` now marks the laws the types hold, and `src/laws.test-d.ts` proves them. The tarball leaves out the type tests.

no demo impact: the same conditions throw the same messages; only a `code` and a `remediation` were added.
