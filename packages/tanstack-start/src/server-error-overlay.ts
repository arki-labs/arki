/**
 * Server-side error overlay for TanStack Start `entry-server.ts`.
 *
 * Wraps a fetch handler so that:
 *   - Thrown exceptions in dev render a readable HTML page with the stack,
 *     error name/message, and the original request URL.
 *   - Handlers that return a non-Response (`undefined`, a string, a wrapped
 *     proxy, etc.) get caught and surfaced as "Handler returned X" instead
 *     of degrading silently into the framework's HTTP layer (which is what
 *     produced the opaque `[object Response]` body when @sentry/node's
 *     OTel http instrumentation corrupted the response stream).
 *   - Production returns a minimal HTML 500 page — no stack leakage.
 *   - Every argument after the request reaches the inner handler unchanged,
 *     so Start's `{ context }` survives:
 *     `startServer(app, { handler: withServerErrorOverlay(createStartHandler(defaultStreamHandler)) })`.
 *
 * The wrapper is best-applied as the OUTER layer in `entry-server.ts`:
 * ```ts
 * import { withServerErrorOverlay } from '@arki/tanstack-start/server-error-overlay';
 *
 * const inner = async (request: Request): Promise<Response> => {
 *   // your existing fetch handler body
 *   return paraglideMiddleware(request, () => handler.fetch(request));
 * };
 *
 * export default { fetch: withServerErrorOverlay(inner) };
 * ```
 *
 * With `{ trace }` (the `devTrace()` given to `startServer`), the dev page also
 * shows every log record of the failing request and copies it for an agent.
 */
import { serializeError } from '@arki/log';

import { renderDevErrorPage } from './dev-page.js';
import type { DevTrace } from './dev-trace.js';
import { currentRequestId } from './dev-trace.js';
import { captureException } from './error-reporting-bridge.js';

/** A fetch handler; whatever follows the request (Start's `{ context }`) passes through untouched. */
type FetchHandler<Rest extends readonly unknown[]> = (request: Request, ...rest: Rest) => Promise<Response> | Response;

const isDev = process.env.NODE_ENV !== 'production';

/** Options of {@link withServerErrorOverlay}. */
export type ServerErrorOverlayOptions = {
  /** The `devTrace()` given to `startServer`: the dev page then shows and copies the request's server log. */
  readonly trace?: DevTrace | undefined;
};

export function withServerErrorOverlay<Rest extends readonly unknown[]>(
  handler: FetchHandler<Rest>,
  options: ServerErrorOverlayOptions = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request, ...rest) => {
    try {
      const result = await handler(request, ...rest);
      if (!(result instanceof Response)) {
        const fakeError = new Error(
          `entry-server fetch handler returned ${describe(result)}, expected Response`,
        );
        return errorResponse(request, fakeError, 'handler-returned-non-response', options.trace);
      }
      return result;
    } catch (error) {
      captureException(error, {
        tags: { source: '@arki/tanstack-start/server-error-overlay' },
        extra: { url: request.url, method: request.method },
      });
      return errorResponse(request, normalizeError(error), 'handler-threw', options.trace);
    }
  };
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    typeof value === 'symbol' ||
    typeof value === 'function'
  ) {
    return `${typeof value}(${String(value).slice(0, 80)})`;
  }
  return `${value.constructor?.name ?? 'object'} (${Object.prototype.toString.call(value)})`;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(typeof error === 'string' ? error : describe(error));
}

function errorResponse(request: Request, error: Error, kind: string, trace: DevTrace | undefined): Response {
  if (!isDev) {
    return new Response(MINIMAL_PROD_HTML, {
      status: 500,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }
  const requestId = currentRequestId();
  const served = trace === undefined || requestId === undefined ? undefined : trace.request(requestId);
  const html = renderDevErrorPage('Server error', {
    where: `server request (${kind})`,
    request: { method: request.method, url: request.url, ...(requestId === undefined ? {} : { requestId }) },
    error: serializeError(error),
    traces: served === undefined ? [] : [served],
  });
  return new Response(html, {
    status: 500,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

const MINIMAL_PROD_HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><title>Internal Server Error</title></head>
<body style="font-family:system-ui;padding:2rem"><h1>500 Internal Server Error</h1><p>Something went wrong on the server. Please try again.</p></body></html>`;
