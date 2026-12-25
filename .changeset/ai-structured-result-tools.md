---
'@arki/ai': minor
---

`generateStructuredResult` takes `tools` and `maxSteps` (new `StructuredResultOptions` type). The model may call the tools before it writes the structured answer, and the returned `usage` covers every step, so an app can price and cap a tool-using agent run from one call. Without `tools` the call is unchanged.

docs: `docs/reference.md` names the two options.
no demo impact: no demo calls `generateStructuredResult`.
