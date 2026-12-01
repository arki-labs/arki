/**
 * `startServer(app, { hot })` — the server entry of a Dot app on TanStack Start.
 *
 * Per request it serves a built client file when one matches, otherwise it
 * gets the started app (or answers 503), builds the typed request context
 * and calls Start's handler with it:
 *
 * ```ts
 * // start/src/server.ts
 * export const server = startServer(app, { hot: import.meta.hot, owner: import.meta.url });
 * export default createServerEntry(server);
 *
 * declare module '@tanstack/react-start' {
 *   interface Register {
 *     server: { requestContext: RequestContextOf<typeof app> };
 *   }
 * }
 * ```
 *
 * The app's runtime is `createAppRuntime` from `@arki/dot/runtime`: one
 * started app per process, and a hot update disposes the old app before the
 * new one starts.
 */
import type { DotAppLifecycle, UnitPhases, ServiceRecord } from '@arki/dot';
import type { Failure } from '@arki/failure';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStartHandler, defaultStreamHandler } from '@tanstack/react-start/server';

import { createAppRuntime } from '@arki/dot/runtime';
import { invariant, isFailure } from '@arki/failure';
import { getLogger, serializeFailure, withContext } from '@arki/log';

import { renderDevErrorPage } from './dev-page.js';
import type { DevErrorReport } from './dev-report.js';
import { DEV_TRACE_PATH, formatAgentReport, rootCause } from './dev-report.js';
import type { DevTrace } from './dev-trace.js';
import { finishRequest, traceRequest } from './dev-trace.js';
import { ApplicationUnavailable, failureResponse, thrownResponse } from './failures.js';
import type { StartRequestContext, StartServices, WithStart } from './request-context.js';

export { withForwardedProto } from './forwarded-proto.js';
export { devTrace, type DevTrace, type DevTraceOptions } from './dev-trace.js';
export type { DevTraceRecord, DevTraceRequest } from './dev-report.js';

const log = getLogger('arki:tanstack-start');

/** Start's request handler, as `startServer` calls it. */
export type StartHandler<Context> = (
  request: Request,
  options: { readonly context: Context },
) => Response | Promise<Response>;

/** The options `createAppRuntime` accepts; `hot` and `eager` pass through unchanged. */
type RuntimeOptions = NonNullable<Parameters<typeof createAppRuntime>[1]>;

/**
 * Options of {@link startServer}.
 *
 * @example
 * startServer(app, { hot: import.meta.hot, owner: import.meta.url, eager: env.NODE_ENV === 'production', client: new URL('../client/', import.meta.url) });
 */
export type StartServerOptions<Context> = {
  /** `import.meta.hot`: dispose the old app before a hot update starts the new one. */
  readonly hot?: RuntimeOptions['hot'];
  /**
   * The server entry's `import.meta.url` (`createAppRuntime`'s `owner`). A re-run of the entry
   * disposes the old app before the new one starts, even when the dev server calls no
   * `hot.dispose` (Nitro's dev worker does not).
   */
  readonly owner?: RuntimeOptions['owner'];
  /**
   * Boot the app when the server is created, not on the first request
   * (`createAppRuntime`'s `eager`). Pass `env.NODE_ENV === 'production'`: a
   * production server pays no boot on its first request and shows a boot
   * failure at process start. Leave it off in dev, where Vite re-runs the module.
   */
  readonly eager?: RuntimeOptions['eager'];
  /** Start's handler. Defaults to `createStartHandler(defaultStreamHandler)`. */
  readonly handler?: StartHandler<Context>;
  /**
   * The built client directory (Vite's `dist/client/`), as a URL ending in `/`.
   * Defaults to `../client/` next to the running server script (`dist/server/server.js`).
   */
  readonly client?: URL;
  /**
   * Development diagnostics, from `devTrace()` (the same object the app adds to
   * `configure()` as a channel). With it, each request runs in a log context
   * carrying `requestId` and answers with an `x-request-id` header; a boot
   * failure answers with its full cause chain, fix hint and server log (an HTML
   * page for a browser, JSON otherwise); and `GET /__arki/trace` lists recent
   * requests with their log records (`/__arki/trace/<requestId>` for one).
   * Refused when `NODE_ENV` is `production`: it shows causes and log lines.
   */
  readonly trace?: DevTrace | undefined;
};

/** What `createServerEntry` takes. */
export type StartServer = { readonly fetch: (request: Request) => Promise<Response> };

/** Paths that look like files. Only these try the disk, so SSR routes never pay a failed read. */
const FILE_PATH = /\.[a-z0-9]+$/i;

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function mimeType(pathname: string): string {
  return MIME_TYPES[pathname.slice(pathname.lastIndexOf('.'))] ?? 'application/octet-stream';
}

function defaultClientDir(): URL | undefined {
  const script = process.argv[1];
  return script === undefined ? undefined : new URL('../client/', pathToFileURL(script));
}

/** A built client file, a 404 for a path no file can have, or `undefined` to fall through to Start. */
async function clientFile(request: Request, client: URL): Promise<Response | undefined> {
  const { pathname } = new URL(request.url);
  if (!FILE_PATH.test(pathname)) return undefined;
  let file: string;
  try {
    file = fileURLToPath(new URL(`.${pathname}`, client));
  } catch {
    // An encoded slash (`%2F`, scanner probes) makes the file URL invalid: no client file has that name.
    return new Response('Not Found', { status: 404 });
  }
  let data: Uint8Array<ArrayBuffer>;
  try {
    data = new Uint8Array(await readFile(file));
  } catch {
    return undefined;
  }
  return new Response(data, {
    headers: {
      'Content-Type': mimeType(pathname),
      // Content-hashed files under /assets/ never change. Icons, manifest and service worker can.
      'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    },
  });
}

/** The boot failure stays in the logs; the client only learns to retry. */
function unavailable(failure: Failure): Response {
  log.error('Application unavailable', { code: failure.code, failure });
  return failureResponse(ApplicationUnavailable());
}

/**
 * Development only: the boot failure in full. A browser navigation gets the
 * error page; any other caller gets the usual envelope plus `debug`, holding
 * the serialized failure and the agent report.
 */
function unavailableInDev(failure: Failure, request: Request, trace: DevTrace, requestId: string): Response {
  log.error('Application unavailable', { code: failure.code, failure });
  const error = serializeFailure(failure);
  const served = trace.request(requestId);
  const report: DevErrorReport = {
    where: 'server boot (the Dot app did not start)',
    request: { method: request.method, url: request.url, requestId },
    error,
    traces: served === undefined ? [] : [served],
  };
  const unavailableFailure = ApplicationUnavailable();
  if (request.headers.get('accept')?.includes('text/html') === true) {
    return new Response(renderDevErrorPage('App failed to boot', report), {
      status: unavailableFailure.status,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  return Response.json(
    {
      error: {
        code: unavailableFailure.code,
        message: unavailableFailure.message,
        debug: { cause: rootCause(error), failure: error, report: formatAgentReport(report) },
      },
    },
    { status: unavailableFailure.status, headers: { 'cache-control': 'no-store' } },
  );
}

/** `GET /__arki/trace` (recent requests) and `GET /__arki/trace/<requestId>` (one). */
function traceResponse(trace: DevTrace, pathname: string): Response {
  const headers = { 'cache-control': 'no-store' };
  if (pathname === DEV_TRACE_PATH) return Response.json({ requests: trace.requests() }, { headers });
  const one = trace.request(decodeURIComponent(pathname.slice(DEV_TRACE_PATH.length + 1)));
  return one === undefined
    ? Response.json({ error: { code: 'tanstack_start.trace_not_found', message: 'No trace for this request id.' } }, { status: 404, headers })
    : Response.json(one, { headers });
}

/** The response with an `x-request-id` header. A fresh `Response`, since a handler's own may have immutable headers. */
function withRequestId(response: Response, requestId: string): Response {
  const headers = new Headers(response.headers);
  headers.set('x-request-id', requestId);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Start's own handler, typed for any app's context. */
type AnyStartContext = StartRequestContext<StartServices, unknown, unknown>;

/** A Dot app with the `tanstackStart()` entrypoint, as `startServer` serves it. */
type StartApp<Services extends ServiceRecord, Rpc, Session> = DotAppLifecycle<
  WithStart<Services, Rpc, Session>,
  Failure,
  Failure,
  UnitPhases
>;

/**
 * The app `build` returns, built on its first lifecycle call and kept. The runtime's first call is
 * `start()`, at boot, so `build` may read the process env: nothing runs when the module loads.
 */
function builtAtBoot<Services extends ServiceRecord, Rpc, Session>(
  build: () => StartApp<Services, Rpc, Session>,
): StartApp<Services, Rpc, Session> {
  let built: StartApp<Services, Rpc, Session> | undefined;
  const app = () => (built ??= build());
  return { configure: () => app().configure(), boot: () => app().boot(), start: () => app().start() };
}

/**
 * The server entry of a Dot app on TanStack Start. Pass the result to
 * `createServerEntry`.
 *
 * Per request: a built client file under the `client` directory is served
 * directly (immutable cache under `/assets/`, one hour elsewhere, 404 for
 * `%2F` probes). Otherwise the started app is fetched; a boot failure is
 * logged and answered 503 without its cause (in full with `trace`, see
 * {@link StartServerOptions.trace}). The request context
 * (`services`, `rpc`, `session`, `requestId`, `signal`) then goes to Start
 * as `handler(request, { context })`. Its type is `RequestContextOf<typeof app>`.
 *
 * `app` may also be a function that returns the app. It runs once, at boot (the first request, or
 * at once with `eager`), never when the module loads. Use it when building the app reads the env,
 * for example to pick its entrypoints: `vite build` loads the server entry without the app's env.
 * A throw from it is a boot failure: logged, and answered 503.
 *
 * @example
 * export const server = startServer(app, { hot: import.meta.hot, owner: import.meta.url });
 * export default createServerEntry(server);
 *
 * @example
 * // The entrypoints depend on the env, so the app is built at boot.
 * export const server = startServer(() => (env.ROLE === 'all' ? withWorker : webOnly), { owner: import.meta.url });
 */
export function startServer<Services extends ServiceRecord, Rpc, Session>(
  app: StartApp<Services, Rpc, Session>,
  options?: StartServerOptions<StartRequestContext<WithStart<Services, Rpc, Session>, Rpc, Session>>,
): StartServer;
export function startServer<Services extends ServiceRecord, Rpc, Session>(
  build: () => StartApp<Services, Rpc, Session>,
  options?: StartServerOptions<StartRequestContext<WithStart<Services, Rpc, Session>, Rpc, Session>>,
): StartServer;
export function startServer<Services extends ServiceRecord, Rpc, Session>(
  app: StartApp<Services, Rpc, Session> | (() => StartApp<Services, Rpc, Session>),
  options: StartServerOptions<StartRequestContext<WithStart<Services, Rpc, Session>, Rpc, Session>> = {},
): StartServer {
  const runtime = createAppRuntime(typeof app === 'function' ? builtAtBoot(app) : app, {
    hot: options.hot,
    owner: options.owner,
    eager: options.eager,
  });
  const handler: StartHandler<StartRequestContext<WithStart<Services, Rpc, Session>, Rpc, Session>> =
    options.handler ?? createStartHandler<{ server: { requestContext: AnyStartContext } }>(defaultStreamHandler);
  const client = options.client ?? defaultClientDir();

  const trace = options.trace;
  invariant(
    trace === undefined || process.env['NODE_ENV'] !== 'production',
    '[@arki/tanstack-start] `startServer({ trace })` shows causes and log lines: pass it only outside production.',
  );

  async function serve(request: Request, requestId?: string): Promise<Response> {
    const started = await runtime.get();
    if (isFailure(started)) {
      return trace === undefined || requestId === undefined
        ? unavailable(started)
        : unavailableInDev(started, request, trace, requestId);
    }
    let own: Awaited<ReturnType<typeof started.services.tanstackStart.context>>;
    try {
      own = await started.services.tanstackStart.context(request, request.signal, requestId);
    } catch (error) {
      // Identity lookups return `null` or a failure for expected outcomes. A throw is a refusal failure or a crash.
      log.error('Request context failed', { error: error instanceof Error ? error : String(error) });
      return thrownResponse(error);
    }
    return handler(request, { context: { services: started.services, ...own } });
  }

  return {
    async fetch(request) {
      const file = client === undefined ? undefined : await clientFile(request, client);
      if (file !== undefined) return file;
      if (trace === undefined) return serve(request);
      const url = new URL(request.url);
      if (url.pathname === DEV_TRACE_PATH || url.pathname.startsWith(`${DEV_TRACE_PATH}/`)) {
        return traceResponse(trace, url.pathname);
      }
      const requestId = crypto.randomUUID();
      const scope = { requestId, method: request.method, path: `${url.pathname}${url.search}`, startedAt: Date.now() };
      const response = await traceRequest(trace, scope, () => withContext({ requestId }, () => serve(request, requestId)));
      finishRequest(trace, requestId, response.status);
      return withRequestId(response, requestId);
    },
  };
}
