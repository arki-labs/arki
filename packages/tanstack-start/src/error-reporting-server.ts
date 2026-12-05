/**
 * Server-side error reporting for TanStack Start apps, through the Sentry Node SDK. Any server that
 * accepts Sentry's event format receives the reports (GlitchTip, Sentry).
 *
 * Call once at the top of `src/entry-server.ts(x)` before any other
 * imports — Sentry's Node SDK relies on instrumenting modules at load
 * time. Importing the router or business logic before `initErrorReportingServer`
 * means those modules won't be wrapped.
 *
 * `errorReportingRequestMiddleware`, `errorReportingFunctionMiddleware`,
 * `wrapFetchWithErrorReporting` and `wrapMiddlewaresWithErrorReporting` are
 * `@sentry/tanstackstart-react`'s middleware helpers under neutral names —
 * apps wire them into TanStack Start's global middleware registry to
 * instrument server functions and route loaders.
 *
 * Error reporting is **opt-in via DSN**. When `dsn` is missing, empty, whitespace-only,
 * or causes `Sentry.init` to throw (e.g. malformed URL), `initErrorReportingServer`
 * silently disables error reporting for the app. That lets every app call this
 * unconditionally — `initErrorReportingServer({ dsn: process.env.ERROR_REPORTING_DSN })` —
 * with reporting activating only when a valid DSN is actually set.
 */
import type { Integration } from '@sentry/core';
import * as Sentry from '@sentry/node';

import { registerErrorCapture } from './error-reporting-bridge.js';
import { errorReportingDataCollection } from './error-reporting-data-collection.js';

export type InitErrorReportingServerOptions = {
  /**
   * DSN of the error-reporting project. When missing, empty, whitespace-only, or malformed,
   * `initErrorReportingServer` is a silent no-op. Typically set via
   * `process.env.ERROR_REPORTING_DSN`.
   */
  dsn?: string | null;
  environment?: string;
  release?: string;
  /** Server-side tracing rate. Defaults to `1.0` in dev, `0.1` in prod. */
  tracesSampleRate?: number;
  /** Extra integrations merged with defaults. */
  integrations?: Integration[];
};

const isDev = process.env.NODE_ENV !== 'production';

export function initErrorReportingServer(options: InitErrorReportingServerOptions): void {
  const {
    dsn,
    environment = process.env.NODE_ENV ?? 'development',
    release,
    tracesSampleRate = isDev ? 1 : 0.1,
    integrations: extraIntegrations = [],
  } = options;

  const normalizedDsn = typeof dsn === 'string' ? dsn.trim() : '';
  if (!normalizedDsn) return;

  try {
    Sentry.init({
      dsn: normalizedDsn,
      environment,
      release,
      integrations: [...extraIntegrations],
      tracesSampleRate,
      dataCollection: errorReportingDataCollection,
    });
  } catch (error) {
    // Malformed DSN or other init failure — stay off rather than crash boot.
    // eslint-disable-next-line no-console
    console.warn('[arki/tanstack-start] error reporting disabled — init failed:', error);
    return;
  }

  registerErrorCapture((error, hint) => Sentry.captureException(error, hint));
}

// Sentry@10 introduced middleware-based instrumentation for TanStack Start.
// These helpers are passed to TanStack Start's global middleware registry
// (`createMiddleware().server(...)`) to wrap server functions and route
// loaders. See https://docs.sentry.io/platforms/javascript/guides/tanstackstart-react/.
export {
  sentryGlobalFunctionMiddleware as errorReportingFunctionMiddleware,
  sentryGlobalRequestMiddleware as errorReportingRequestMiddleware,
  wrapFetchWithSentry as wrapFetchWithErrorReporting,
  wrapMiddlewaresWithSentry as wrapMiddlewaresWithErrorReporting,
} from '@sentry/tanstackstart-react';
export * as Sentry from '@sentry/node';
