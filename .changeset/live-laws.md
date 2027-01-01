---
'@arki/live': patch
---

Type-test files never ship in `dist` or the tarball. AGENTS.md tags the laws the types hold, proven in `src/laws.test-d.ts`. Shipped code has no plain throw: every error was already a coded `LiveError`.

no demo impact: only packaging and docs for agents changed; no runtime code changed.
