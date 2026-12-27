# Failure details

The fine print behind the failure table in the README.

Callbacks run once per accepted attempt. A returned callback failure keeps its identity. A thrown callback defect becomes `UnexpectedDefect` whose private cause is the original error; concurrent loss or cleanup evidence is attached when possible. A lost lock returns `LockLost` by default; `onLost: 'ignore'` accepts a completed callback value. No failure authorizes automatic replay of work that may have produced effects. Leadership stops after ownership loss, a returned callback failure or a callback defect; successful terms may campaign again as documented.

After a completed callback, release uncertainty preserves that callback result. It increments `locks.counters.releaseErrors`, records the release span and counter, logs the failure and calls `onReleaseError` with `LockReleaseFailed`. The observer's synchronous throw or rejected promise cannot replace the result or rerun the callback. Manual `guard.release()` returns the canonical failure. ECMAScript async disposal and Dot lifecycle disposal are foreign void protocols: their explicit `UnexpectedFailure` bridge retains canonical evidence for the owning supervisor.

Store calls remain bounded by `storeTimeout` (default `10s`). A timeout has unknown ownership; a late grant is returned with its original token. `pgTransaction` awaits the caller's transaction statement before returning, so cancellation cannot hand a connection back while a statement still runs. Raw provider query/client handles remain foreign APIs. Every named store owns its returned acquire/release/extend/wait/dispose outcomes; contention stays `undefined` in the low-level store protocol.

Default OpenTelemetry spans cover manager acquisition/run/lead/release/extend and named backend operations, including DDL and disposal. `lock.operations` counts bounded operation/outcome dimensions. Raw keys, tokens, fences and callback payloads never become default attributes. Instrumentation runs safely without an SDK and cannot replay an effect. Pure key helpers and memory-map operations need no provider span. Libraries never configure global telemetry.

Keys, owner tokens and fences have separate nominal types. Their canonical schemas live at `@arki/lock/zod`; parsing preserves existing persisted bytes. A fence remains scoped to the issuing backend's declared guarantee.
