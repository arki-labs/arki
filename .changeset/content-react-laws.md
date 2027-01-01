---
'@arki/content-react': patch
---

The type-test files (`src/**/*.test-d.ts`) stay out of the published tarball and out of `dist/`. `src/laws.test-d.ts` proves the laws the types hold.

no demo impact: only the packed file list changed; no code or public signature changed.
