---
'@arki/tanstack-start': patch
---

`initSentryClient` no longer sends a view transition the browser skipped. When a second transition starts before the first ends (a second click, a page change during an animation), the browser rejects the first one's `ready` promise with `AbortError: Transition was skipped`. TanStack Router starts a transition per navigation and does not catch it, so every fast double click reached the error tool as an unhandled rejection, though the page updated as asked. The filter matches only an `AbortError` whose message names the transition, before and after the SDK loads; other aborts and other transition errors are still sent.

no demo impact: no demo shows error reporting.
