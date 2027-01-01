---
'@arki/kv': patch
---

No plain `Error` is thrown in shipped code any more. The boot probe now returns its reason instead of throwing it, and `streamAdd` checks the XADD id with `invariant`. Type-test files no longer ship in `dist` or the tarball. AGENTS.md tags the law the types hold, proven in `src/laws.test-d.ts`.

no demo impact: the same conditions fail in the same way; only internal throws and packaging changed.
