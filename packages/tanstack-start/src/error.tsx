/**
 * Rich `defaultErrorComponent` for TanStack Router.
 *
 * Drop into `createRouter({ defaultErrorComponent: RootErrorComponent })`.
 *
 * Production: minimal recoverable card (icon + title + reason + actions).
 *
 * Development: also dumps the full error name, message, stack, cause chain,
 * and React component stack so the cause is visible without opening devtools.
 * The dev branch is tree-shaken in production via `import.meta.env.DEV`.
 */
import { useEffect, useState } from 'react';
import type { ErrorComponentProps } from '@tanstack/react-router';
import { useMatches } from '@tanstack/react-router';

import { ArrowClockwiseIcon, BugIcon, CopyIcon, HouseSimpleIcon, WarningIcon } from '@arki/icons/phosphor';
import { Button } from '@arki/ui/button';
import { cn } from '@arki/ui/utils';

import type { DevTraceRequest } from './dev-report.js';
import { formatAgentReport, thrownFields } from './dev-report.js';
import { failedSince, fetchServerTraces } from './dev-trace-client.js';
import { captureException } from './error-reporting-bridge.js';

type RootErrorComponentProps = ErrorComponentProps<unknown> & {
  /**
   * Optional className applied to the outer wrapper. Use this when an app
   * wants to override the default centered layout (e.g. embed inside a
   * narrower shell).
   */
  className?: string;
};

export function RootErrorComponent({ error, info, reset, className }: RootErrorComponentProps) {
  const normalized = normalizeError(error);
  // eslint-disable-next-line turbo/no-undeclared-env-vars -- Vite's build-mode flag, not an environment variable
  const isDev = import.meta.env.DEV;

  // Forward to error reporting via the local bridge. No-op when the host app
  // hasn't called `initErrorReportingClient` — which avoids pulling `@sentry/*`
  // into bundles for apps that never opt in.
  useEffect(() => {
    captureException(error, {
      contexts: {
        react: info?.componentStack ? { componentStack: info.componentStack } : {},
        source: { from: '@arki/tanstack-start/error#RootErrorComponent' },
      },
    });
  }, [error, info?.componentStack]);

  return (
    <div
      role="alert"
      className={cn(
        'flex min-h-dvh flex-col items-center justify-center gap-6 bg-background p-6',
        className,
      )}
    >
      <div className="w-full max-w-2xl rounded-md border border-destructive/30 bg-destructive/5 p-8 text-center">
        <WarningIcon className="mx-auto mb-3 size-8 text-destructive" aria-hidden="true" />
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {normalized.message || 'An unexpected error interrupted the page render.'}
        </p>
        <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
          <Button onClick={reset}>
            <ArrowClockwiseIcon className="size-4" aria-hidden="true" />
            Try again
          </Button>
          <Button variant="outline" asChild>
            <a href="/">
              <HouseSimpleIcon className="size-4" aria-hidden="true" />
              Back to home
            </a>
          </Button>
        </div>
      </div>

      {isDev ? (
        <DevDiagnostics error={error} componentStack={info?.componentStack} />
      ) : null}
    </div>
  );
}

type NormalizedError = {
  name: string;
  message: string;
  stack?: string;
  causes: { name: string; message: string; stack?: string }[];
};

function normalizeError(error: unknown): NormalizedError {
  if (error instanceof Error) {
    // Cause chains are arbitrary user data: they can be cyclic (e.cause === e)
    // or unboundedly deep, and this runs during SSR — walk them guarded.
    const causes: NormalizedError['causes'] = [];
    const seen = new Set<Error>([error]);
    let current = (error as Error & { cause?: unknown }).cause;
    while (current instanceof Error && !seen.has(current) && causes.length < 10) {
      seen.add(current);
      causes.push({ name: current.name, message: current.message, stack: current.stack });
      current = (current as Error & { cause?: unknown }).cause;
    }
    return { name: error.name, message: error.message, stack: error.stack, causes };
  }
  if (typeof error === 'string') {
    return { name: 'Error', message: error, causes: [] };
  }
  return { name: 'UnknownError', message: safeStringify(error), causes: [] };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}


/** What the dev server's trace says about this page, once read. */
type ServerTraces =
  | { readonly kind: 'loading' }
  | { readonly kind: 'off' }
  | { readonly kind: 'ready'; readonly failed: readonly DevTraceRequest[] };

/** Server requests that logged an error since this page started loading (`devTrace()` on the server). */
function useServerTraces(): ServerTraces {
  const [traces, setTraces] = useState<ServerTraces>({ kind: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    void fetchServerTraces(controller.signal).then(requests => {
      if (controller.signal.aborted) return;
      setTraces(requests === undefined ? { kind: 'off' } : { kind: 'ready', failed: failedSince(requests, performance.timeOrigin).slice(0, 5) });
    });
    return () => controller.abort();
  }, []);
  return traces;
}

/**
 * The dev-only diagnostics block: the error, its causes, the server requests
 * that logged an error since the page loaded (with `devTrace()` on the
 * server) and a "Copy for agent" button. `RootErrorComponent` renders it in
 * development; an app with its own error page renders it there, gated by
 * `import.meta.env.DEV`.
 *
 * @example
 * {import.meta.env.DEV ? <DevDiagnostics error={error} componentStack={info?.componentStack} /> : null}
 */
export function DevDiagnostics({
  error,
  componentStack,
}: {
  error: unknown;
  componentStack?: string | undefined;
}) {
  const normalized = normalizeError(error);
  const traces = useServerTraces();
  const [copied, setCopied] = useState(false);
  // A route whose `beforeLoad` or `loader` threw holds the error on its match; with none, a component threw while rendering.
  const failedRoutes = useMatches({
    select: matches => matches.filter(match => match.status === 'error').map(match => match.routeId),
  });

  async function copyReport() {
    const thrownBy =
      failedRoutes.length > 0
        ? `beforeLoad or loader of ${failedRoutes.join(', ')}`
        : 'a component while rendering (no route match failed)';
    const report = formatAgentReport({
      where: 'browser render (TanStack Router error boundary)',
      request: { method: 'GET', url: window.location.href },
      error: thrownFields(error),
      traces: traces.kind === 'ready' ? traces.failed : [],
      extra: {
        'Thrown by': thrownBy,
        ...(componentStack ? { 'React component stack': componentStack } : {}),
      },
    });
    await navigator.clipboard.writeText(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <details
      open
      className="w-full max-w-4xl rounded-md border border-border bg-card text-left text-card-foreground shadow-sm"
    >
      <summary className="flex cursor-pointer items-center gap-2 rounded-t-md border-b border-border bg-muted/40 px-4 py-2 text-sm font-medium">
        <BugIcon className="size-4 text-muted-foreground" aria-hidden="true" />
        Dev diagnostics
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          dev-only — never shipped to production
        </span>
      </summary>
      <div className="space-y-4 p-4 font-mono text-xs">
        <div className="flex items-center gap-2 font-sans">
          <Button size="sm" onClick={() => void copyReport()} disabled={traces.kind === 'loading'}>
            <CopyIcon className="size-4" aria-hidden="true" />
            {copied ? 'Copied' : 'Copy for agent'}
          </Button>
          <span className="text-muted-foreground">
            {traces.kind === 'loading'
              ? 'Reading the server log…'
              : traces.kind === 'off'
                ? 'Server log off: pass devTrace() to startServer to include it.'
                : `${String(traces.failed.length)} server request(s) logged an error since this page loaded.`}
          </span>
        </div>
        <DiagnosticBlock label={normalized.name} body={normalized.message} stack={normalized.stack} />
        {normalized.causes.map((cause, index) => (
          <DiagnosticBlock
            key={`${cause.name}-${index}`}
            label={`caused by · ${cause.name}`}
            body={cause.message}
            stack={cause.stack}
          />
        ))}
        {traces.kind === 'ready'
          ? traces.failed.map(trace => (
              <DiagnosticBlock
                key={trace.requestId}
                label={`server · ${trace.method ?? ''} ${trace.path ?? ''} → ${String(trace.status ?? '…')}`}
                body={trace.records.filter(record => record.level >= 13).map(record => `${record.levelName} [${record.category}] ${record.message}`).join('\n')}
                stack={trace.records.map(record => record.line).join('\n')}
              />
            ))
          : null}
        {componentStack ? (
          <DiagnosticBlock label="React component stack" body="" stack={componentStack} />
        ) : null}
      </div>
    </details>
  );
}

function DiagnosticBlock({
  label,
  body,
  stack,
}: {
  label: string;
  body: string;
  stack?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      {body ? <div className="whitespace-pre-wrap text-foreground">{body}</div> : null}
      {stack ? (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
          {stack}
        </pre>
      ) : null}
    </div>
  );
}
