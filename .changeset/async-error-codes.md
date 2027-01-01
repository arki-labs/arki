---
'@arki/async': patch
---

The internal "cannot happen" checks in scopes, `debounce`/`throttle` and telemetry now use `invariant` from `@arki/failure`. If one ever fails, it throws a `FailureError` with the stable code `ARKI_FAILURE_E008` instead of a plain `Error`. Nothing else changes.

no demo impact: these checks never fail in correct use; only the class of an internal bug report changed.
