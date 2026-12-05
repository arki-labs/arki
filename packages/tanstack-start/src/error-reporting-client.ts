/**
 * Browser-side error reporting for TanStack Start apps, through the Sentry browser SDK. Any server
 * that accepts Sentry's event format receives the reports (GlitchTip, Sentry).
 *
 * Call once at the top of `src/entry-client.tsx`, BEFORE importing the
 * router.
 *
 * The SDK loads late, on purpose. `initErrorReportingClient` returns at once and
 * imports `@sentry/react` only after the page's `load` event and an idle
 * moment, so the SDK (about 100 KB) never competes with the page's own first
 * requests, and a page without a DSN never downloads it. Until it loads,
 * errors sent through `captureException` (`./error-reporting/bridge`) and uncaught
 * errors and rejections are kept, up to 50, and sent once the SDK is ready.
 *
 * Error reporting is **opt-in via DSN**. When `dsn` is missing, empty, whitespace-only,
 * or causes `Sentry.init` to throw (e.g. malformed URL), `initErrorReportingClient`
 * silently disables error reporting for the app. That lets every app call this
 * unconditionally — `initErrorReportingClient({ dsn: import.meta.env.VITE_ERROR_REPORTING_DSN })` —
 * with reporting activating only when a valid DSN is actually set.
 */
import type { Integration } from '@sentry/core';
import { z } from 'zod';

import { is } from '@arki/schema';

import type { CaptureHint } from './error-reporting-bridge.js';
import { registerErrorCapture } from './error-reporting-bridge.js';
import { errorReportingDataCollection } from './error-reporting-data-collection.js';

/** How many errors are kept while the SDK loads. Past this, the oldest are dropped. */
const EARLY_ERROR_LIMIT = 50;

/**
 * A view transition the browser skipped because a newer one started: a second click, or a page
 * change during an animation. The browser rejects the skipped transition's `ready` promise with an
 * AbortError, and TanStack Router never catches it. The update still ran; only the animation was
 * lost, so it is never a bug and is not sent. Every browser's message names the transition
 * ("Transition was skipped", "ViewTransition"), which keeps other AbortErrors reported.
 */
const skippedViewTransitionSchema = z
  .instanceof(DOMException)
  .refine((error) => error.name === 'AbortError' && /transition/i.test(error.message));

export type InitErrorReportingClientOptions = {
  /**
   * DSN of the error-reporting project. When missing, empty, whitespace-only, or malformed,
   * `initErrorReportingClient` is a silent no-op. Typically set via
   * `import.meta.env.VITE_ERROR_REPORTING_DSN`.
   */
  dsn?: string | null;
  /**
   * Environment tag (e.g. 'production', 'staging'). Defaults to
   * `import.meta.env.MODE`.
   */
  environment?: string;
  /**
   * App release identifier (e.g. git SHA). Optional but recommended in
   * production for correlating events to deploys.
   */
  release?: string;
  /**
   * Tracing sample rate in [0, 1]. Defaults to `1.0` in dev and `0.1`
   * in production.
   */
  tracesSampleRate?: number;
  /**
   * Session replay sample rate in [0, 1]. Defaults to `0`. Set to a small
   * value (e.g. `0.1`) in production if you want session replays.
   */
  replaysSessionSampleRate?: number;
  /**
   * Replay-on-error sample rate in [0, 1]. Defaults to `1.0` (always
   * record replays for errored sessions). Costs nothing if
   * `replaysSessionSampleRate` is also 0 — replays only kick in on error.
   */
  replaysOnErrorSampleRate?: number;
  /**
   * Extra integrations to merge with the defaults. Useful for adding
   * `replayIntegration()`, `feedbackIntegration()`, etc.
   */
  integrations?: Integration[];
};

export function initErrorReportingClient(options: InitErrorReportingClientOptions): void {
  const {
    dsn,
    environment = import.meta.env.MODE,
    release,
    // eslint-disable-next-line turbo/no-undeclared-env-vars -- Vite's build-mode flag, not an environment variable
    tracesSampleRate = import.meta.env.DEV ? 1 : 0.1,
    replaysSessionSampleRate = 0,
    replaysOnErrorSampleRate = 1,
    integrations: extraIntegrations = [],
  } = options;

  const normalizedDsn = typeof dsn === 'string' ? dsn.trim() : '';
  if (!normalizedDsn) return;

  // Until the SDK is ready, keep what fails: errors sent through the bridge, and uncaught ones.
  // Each kept error gets its event id now, so the caller can show it before the SDK has loaded.
  const early: { error: unknown; hint?: CaptureHint; eventId: string }[] = [];
  const keep = (error: unknown, hint?: CaptureHint): string | undefined => {
    if (is(error, skippedViewTransitionSchema)) return undefined;
    if (early.length === EARLY_ERROR_LIMIT) early.shift();
    const eventId = newEventId();
    early.push({ error, hint, eventId });
    return eventId;
  };
  const keepUncaught = (event: ErrorEvent): void => {
    keep(event.error ?? event.message);
  };
  const keepRejection = (event: PromiseRejectionEvent): void => {
    keep(event.reason);
  };
  registerErrorCapture(keep);
  globalThis.addEventListener('error', keepUncaught);
  globalThis.addEventListener('unhandledrejection', keepRejection);
  // Sentry installs its own global handlers in `init()`; ours stop just before it.
  const stopKeeping = (): void => {
    globalThis.removeEventListener('error', keepUncaught);
    globalThis.removeEventListener('unhandledrejection', keepRejection);
  };
  const stayOff = (reason: string, error: unknown): void => {
    stopKeeping();
    early.length = 0;
    registerErrorCapture(() => {
      // From now on a capture goes nowhere, as with no DSN, so there is no event id.
    });
    // eslint-disable-next-line no-console
    console.warn(`[arki/tanstack-start] error reporting disabled — ${reason}:`, error);
  };

  afterLoadAndIdle(() => {
    void import('@sentry/react').then(
      (Sentry) => {
        stopKeeping();
        try {
          Sentry.init({
            dsn: normalizedDsn,
            environment,
            release,
            integrations: [Sentry.browserTracingIntegration(), ...extraIntegrations],
            tracesSampleRate,
            replaysSessionSampleRate,
            replaysOnErrorSampleRate,
            dataCollection: errorReportingDataCollection,
            // Sentry's own handlers catch unhandled rejections once it is on; drop skipped transitions there too.
            beforeSend: (event, hint) => (is(hint.originalException, skippedViewTransitionSchema) ? null : event),
          });
        } catch (error) {
          // Malformed DSN or other init failure — stay off rather than crash the app.
          stayOff('init failed', error);
          return;
        }
        // Sentry returns the event id; a kept error is sent under the id it was given when kept.
        const send = (error: unknown, hint?: CaptureHint, eventId?: string): string | undefined =>
          is(error, skippedViewTransitionSchema)
            ? undefined
            : Sentry.captureException(error, { event_id: eventId, captureContext: hint });
        registerErrorCapture(send);
        for (const kept of early.splice(0)) send(kept.error, kept.hint, kept.eventId);
      },
      (error: unknown) => stayOff('the SDK failed to load', error),
    );
  });
}

/** A Sentry event id: 32 lowercase hex characters, the shape Sentry's own `uuid4()` makes. */
function newEventId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Runs `run` after the page's `load` event, at the browser's next idle moment (at most 3 s later). */
function afterLoadAndIdle(run: () => void): void {
  const whenIdle = (): void => {
    if ('requestIdleCallback' in globalThis) requestIdleCallback(() => run(), { timeout: 3000 });
    else setTimeout(run, 1);
  };
  if (document.readyState === 'complete') whenIdle();
  else globalThis.addEventListener('load', whenIdle, { once: true });
}

