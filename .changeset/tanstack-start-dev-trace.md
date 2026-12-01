---
"@arki/tanstack-start": minor
---

Dev error pages with the request's server log, and **Copy for agent**.

- `devTrace()` (from `./server`) is a log channel that keeps recent records grouped by request. Pass it to `startServer(app, { trace })` and `withServerErrorOverlay(handler, { trace })`. It is refused when `NODE_ENV` is `production`.
- With `trace`, a boot failure answers a browser with an error page (root cause, cause chain, fix hint, the request's log lines) instead of the bare `tanstack_start.unavailable` JSON. JSON callers get the same envelope plus `error.debug`.
- With `trace`, each request runs in a log context with its `requestId`, answers with `x-request-id`, and `GET /__arki/trace[/<requestId>]` serves the kept records.
- `RootErrorComponent` shows the server requests that logged an error since the page loaded, and copies a Markdown report for an agent. `DevDiagnostics` (from `./error`) is the same block for an app's own error page. The devtools get a "Server trace" tab.
- `StartService.context(request, signal, requestId?)` takes the request id, so the context and the logs share one id.
- `withServerErrorOverlay` uses the same page as the boot failure.

Without `trace`, nothing changes: production answers stay as they were.

no demo impact: the demos do not boot a Dot app.
