---
"@arki/tanstack-start": minor
---

`captureException` (`./sentry/bridge`) now returns the Sentry event id, or `undefined` when Sentry is off (no `initSentryClient` / `initSentryServer`, no DSN, or the SDK failed). A page can show it as an error reference that support finds in Sentry.

Breaking:

- `CaptureHandler` must return `string | undefined`: the id of the event it sent, or `undefined`. A handler that returns nothing no longer type-checks.
- `CaptureHint.contexts` is `Record<string, Record<string, unknown>>`: each named context is an object, as Sentry requires. This lets the browser client pass the hint to Sentry without a cast.

On the browser, an error captured while the SDK is still loading gets its id at once; the event is sent later under that same id. If the SDK then fails to load, or more than 50 errors wait, that id is never sent.

Docs: `docs/agent-guide.md` "Start Sentry" names the returned id. no demo impact: no demo calls the bridge.
