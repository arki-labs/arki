---
"@arki/tanstack-start": minor
---

`initSentryClient` loads `@sentry/react` late. It returns at once and imports the SDK with a dynamic
`import()` after the page's `load` event and an idle moment, so the SDK no longer sits in the app's
entry chunk and never competes with the page's first requests. With no DSN it is never downloaded.
Errors sent through `captureException` (`./sentry/bridge`) and uncaught errors and rejections from
before the SDK loads are kept, up to 50, and sent once it is ready.

Breaking (0.x minor):

- Sentry is no longer initialized when `initSentryClient` returns. Report errors through
  `captureException` from `./sentry/bridge`, which keeps them until the SDK is ready.
- The `Sentry` namespace moved from `./sentry/client` to the new `./sentry/browser` entry. Re-exporting
  it from `./sentry/client` kept the whole SDK in every page's entry chunk. Change
  `import { Sentry } from '@arki/tanstack-start/sentry/client'` to
  `import { Sentry } from '@arki/tanstack-start/sentry/browser'`; importing it loads the SDK with the page.

no demo impact: no demo calls `initSentryClient`.
