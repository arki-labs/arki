/**
 * The full Sentry browser SDK (`@sentry/react`), for apps that call it directly.
 *
 * Importing this entry puts the whole SDK in the importing chunk, loaded with the page. Apps that
 * only report errors need `initErrorReportingClient` (`./error-reporting/client`, which loads the SDK once the page
 * is idle) and `captureException` (`./error-reporting/bridge`).
 */
export * as Sentry from '@sentry/react';
