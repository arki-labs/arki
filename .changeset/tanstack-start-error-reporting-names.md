---
'@arki/tanstack-start': minor
---

Breaking: the Sentry entries and helpers now name the job, not the product. `./sentry/client`, `./sentry/server`, `./sentry/browser` and `./sentry/bridge` are `./error-reporting/client`, `./error-reporting/server`, `./error-reporting/browser` and `./error-reporting/bridge`. `initSentryClient` and `initSentryServer` are `initErrorReportingClient` and `initErrorReportingServer` (with `InitErrorReportingClientOptions` and `InitErrorReportingServerOptions`), and `registerSentryCapture` is `registerErrorCapture`. The middleware helpers from `@sentry/tanstackstart-react` are re-exported as `errorReportingFunctionMiddleware`, `errorReportingRequestMiddleware`, `wrapFetchWithErrorReporting` and `wrapMiddlewaresWithErrorReporting`. The devtools panel reads `VITE_ERROR_REPORTING_DSN` instead of `VITE_SENTRY_DSN`. The old names are gone, with no aliases. The SDK is still Sentry's (`@sentry/*` peers, the `Sentry` namespace), so any server that accepts Sentry's event format receives the reports, such as GlitchTip. Upgrade steps: `docs/upgrades/0.5.0-to-0.6.0.md`.

no demo impact: no demo shows error reporting.
