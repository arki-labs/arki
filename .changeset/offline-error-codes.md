---
'@arki/offline': patch
---

Every usage mistake now throws an `OfflineError` (or an `OfflineTypeError`, still a `TypeError`) with a stable code, `ARKI_OFFLINE_E001` to `ARKI_OFFLINE_E005`. The codes and classes come from the new `@arki/offline/errors` entry. The message now starts with the code. AGENTS.md tags the laws the types hold, proven in `src/laws.test-d.ts`. Type-test files no longer ship in the tarball.

no demo impact: the same conditions throw; only the error class, code and message prefix are new.
