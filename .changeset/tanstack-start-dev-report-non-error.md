---
"@arki/tanstack-start": patch
---

The dev error report ("Copy for agent" in `DevDiagnostics`) now reports a thrown value that is not an Error as itself: `NonErrorThrown`, "The page threw a non-Error value (boolean): true". It used to wrap the value in a new Error, so the report's stack was the Copy button's own and pointed the agent at the wrong code.

The report also says what threw: the `beforeLoad` or `loader` of the failed route(s), or a component while rendering.

Docs: none needed. no demo impact.
