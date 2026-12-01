---
"@arki/ui": patch
---

Depends on `@arki/icons` 0.2.2. `@arki/ui` 0.2.2 pinned `@arki/icons` 0.2.1, so an app with `@arki/icons` 0.2.2 installed two copies of it.

no docs impact: only the published @arki/icons pin moves from 0.2.1 to 0.2.2; no API, behaviour or doc text changes.
no demo impact: the demos import @arki/ui and @arki/icons from the workspace, so they already run on icons 0.2.2.
