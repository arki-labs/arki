/**
 * Zero-dependency bridge that lets shared package code call
 * `captureException` without statically importing `@sentry/*`.
 *
 * The init helpers (`error-reporting-client.ts`, `error-reporting-server.ts`) push
 * `Sentry.captureException` into the bridge after `Sentry.init` runs. Any
 * call to `captureException` before registration is a silent no-op, which
 * matches Sentry's own behavior when the SDK hasn't been initialized.
 *
 * This module MUST NOT import from `@sentry/*` so that apps which never
 * opt into error reporting don't pull the SDK into their bundle.
 */

export type CaptureHint = {
  /** Named context objects, as Sentry shows them on the event (`{ react: { componentStack } }`). */
  contexts?: Record<string, Record<string, unknown>>;
  tags?: Record<string, string | number | boolean>;
  extra?: Record<string, unknown>;
};

/**
 * Sends one error. Returns the id of the event it becomes, or
 * `undefined` when nothing will be sent (error reporting is off).
 */
export type CaptureHandler = (error: unknown, hint?: CaptureHint) => string | undefined;

const REGISTRY_KEY = Symbol.for('@arki/tanstack-start.captureHandler');

type Registry = { handler: CaptureHandler | null };

function getRegistry(): Registry {
  const carrier = globalThis as unknown as Record<symbol, Registry | undefined>;
  let registry = carrier[REGISTRY_KEY];
  if (!registry) {
    registry = { handler: null };
    carrier[REGISTRY_KEY] = registry;
  }
  return registry;
}

/**
 * Register a capture handler (Sentry SDK compatible). Called by the opt-in
 * `initErrorReportingClient` / `initErrorReportingServer` helpers after `Sentry.init`.
 */
export function registerErrorCapture(handler: CaptureHandler): void {
  getRegistry().handler = handler;
}

/**
 * Forward an exception to the registered handler and return the event id,
 * so a page can show it as a reference. Returns `undefined` when error
 * reporting has not been initialized, is off, or the handler throws.
 *
 * @example
 * const eventId = captureException(error);
 * if (eventId) showReference(eventId.slice(0, 6));
 */
export function captureException(error: unknown, hint?: CaptureHint): ReturnType<CaptureHandler> {
  const { handler } = getRegistry();
  if (!handler) return undefined;
  try {
    return handler(error, hint);
  } catch {
    // Handler must never throw out of this codepath.
    return undefined;
  }
}
