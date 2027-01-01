---
'@arki/clock': patch
---

A custom clock whose `setTimer` returns no cancel function now fails with `ClockError` code `ARKI_CLOCK_E004`. `sleep` still returns `UnexpectedDefect`, with this error as its private `cause` (it was a plain `TypeError`). `src/laws.test-d.ts` proves the laws the types hold.

no demo impact: only a broken custom clock reaches the new code, and the returned outcome is unchanged.
