---
'@arki/dot': patch
---

`@arki/dot` throws no plain `Error` in its shipped source any more.

- `dotVite` fails `vite build` with a `DotUnitError` whose code is `dot.vite_build_failed` (new in `DOT_VITE_ERROR_CODES`, exported from `@arki/dot/vite`). Vite lists it in its `errors` and moves that code to `pluginCode`. The message is the same as before, and `cause` is still the Dot failure.
- `DotUnitError` takes an optional `cause`.
- `renderProjection` returns `dot.projection_execution_failed` directly for output that is not JSON and for a `render` or `consolePage` that returns no string. Same code, same data and message.
- A hook that returns something other than `undefined` or a `Failure` fails the same way as before, with the same message, without an internal throw.

no demo impact: the codes, messages and failures callers see stay the same; only the Vite build error gains a code.
