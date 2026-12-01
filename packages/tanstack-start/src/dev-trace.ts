/**
 * `devTrace()`: a development log channel that keeps recent log records
 * grouped by request, so an error page can show everything one request
 * logged (boot, SSR, in-process oRPC calls) and copy it for an agent.
 *
 * The app adds it to `configure()` as a channel and hands the same object to
 * `startServer(app, { trace })`. Libraries never call `configure()`, so the
 * wiring is the app's.
 *
 * The request a record belongs to is read from an `AsyncLocalStorage` scope
 * `startServer` opens per request, at the moment the record is written. Sinks
 * write synchronously, so the scope is the emitting call's. It does not need
 * the log library's own context store.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { LogRecord, Sink } from '@arki/log';

import { json } from '@arki/log';

import type { DevTraceRecord, DevTraceRequest } from './dev-report.js';

/** The request a log record belongs to. */
type RequestScope = {
  readonly requestId: string;
  readonly method: string;
  readonly path: string;
  readonly startedAt: number;
};

/** A request's records while it is being collected. */
type Bucket = {
  readonly scope: RequestScope | undefined;
  status: number | undefined;
  level: number;
  dropped: number;
  readonly records: DevTraceRecord[];
};

/** The id of the bucket for records written outside any request (eager boot, jobs). */
const PROCESS = 'process';

const requestScope = new AsyncLocalStorage<RequestScope>();

/**
 * The trace channel. Pass it to `configure()` as a channel and to
 * `startServer(app, { trace })`. Development only: it keeps causes and log
 * lines that a production answer must never show.
 */
export type DevTrace = Sink & {
  /** The kept requests, newest first. The process bucket comes first when it has records. */
  readonly requests: () => readonly DevTraceRequest[];
  /** One request's records, or `undefined` when it logged nothing or was evicted. */
  readonly request: (requestId: string) => DevTraceRequest | undefined;
};

/** Options of {@link devTrace}. */
export type DevTraceOptions = {
  /** How many requests to keep. Older ones are dropped first. Default 50. */
  readonly requests?: number;
  /** How many records to keep per request. Later records push out earlier ones. Default 300. */
  readonly recordsPerRequest?: number;
};

/** The buckets of each trace, keyed by the trace object, so the public type carries only reads. */
const bucketsOf = new WeakMap<DevTrace, { readonly open: (scope: RequestScope) => void; readonly finish: (requestId: string, status: number) => void }>();

/**
 * A development log channel that keeps recent records grouped by request.
 *
 * @example
 * const trace = env.NODE_ENV === 'production' ? undefined : devTrace();
 * if (trace !== undefined) {
 *   configure({ channels: { stdout: stdout(), trace }, default: { level: 'info', channels: ['stdout', 'trace'] } });
 * }
 * export const server = startServer(app, { trace });
 */
export function devTrace(options: DevTraceOptions = {}): DevTrace {
  const maxRequests = options.requests ?? 50;
  const maxRecords = options.recordsPerRequest ?? 300;
  const format = json();
  const buckets = new Map<string, Bucket>();

  function bucketFor(scope: RequestScope | undefined): Bucket {
    const id = scope?.requestId ?? PROCESS;
    const found = buckets.get(id);
    if (found !== undefined) return found;
    const bucket: Bucket = { scope, status: undefined, level: 0, dropped: 0, records: [] };
    buckets.set(id, bucket);
    // Evict the oldest request. The process bucket stays: it holds boot and job records.
    if (buckets.size > maxRequests + 1) {
      for (const key of buckets.keys()) {
        if (key === PROCESS) continue;
        buckets.delete(key);
        break;
      }
    }
    return bucket;
  }

  function view(id: string, bucket: Bucket): DevTraceRequest {
    return {
      requestId: id,
      ...(bucket.scope === undefined
        ? {}
        : { method: bucket.scope.method, path: bucket.scope.path }),
      startedAt: bucket.scope?.startedAt ?? bucket.records[0]?.time ?? 0,
      ...(bucket.status === undefined ? {} : { status: bucket.status }),
      level: bucket.level,
      dropped: bucket.dropped,
      records: [...bucket.records],
    };
  }

  const trace: DevTrace = {
    write(record: LogRecord) {
      const bucket = bucketFor(requestScope.getStore());
      bucket.level = Math.max(bucket.level, record.level);
      bucket.records.push({
        time: record.time,
        level: record.level,
        levelName: record.levelName,
        category: record.category,
        message: record.message(),
        ...(record.traceId === undefined ? {} : { traceId: record.traceId }),
        line: format(record),
      });
      if (bucket.records.length > maxRecords) {
        bucket.records.shift();
        bucket.dropped += 1;
      }
    },
    requests() {
      // The map keeps requests in the order they started: walk it backwards for newest first.
      const process = buckets.get(PROCESS);
      const out: DevTraceRequest[] = process === undefined || process.records.length === 0 ? [] : [view(PROCESS, process)];
      const entries = [...buckets.entries()];
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index];
        if (entry !== undefined && entry[0] !== PROCESS) out.push(view(entry[0], entry[1]));
      }
      return out;
    },
    request(requestId) {
      const bucket = buckets.get(requestId);
      return bucket === undefined ? undefined : view(requestId, bucket);
    },
  };
  bucketsOf.set(trace, {
    open: scope => void bucketFor(scope),
    finish(requestId, status) {
      const bucket = buckets.get(requestId);
      if (bucket !== undefined) bucket.status = status;
    },
  });
  return trace;
}

/** Runs `serve` inside a request scope: every record written meanwhile lands in this request's bucket. */
export function traceRequest<Result>(trace: DevTrace, scope: RequestScope, serve: () => Result): Result {
  bucketsOf.get(trace)?.open(scope);
  return requestScope.run(scope, serve);
}

/** Records the response status of a traced request. */
export function finishRequest(trace: DevTrace, requestId: string, status: number): void {
  bucketsOf.get(trace)?.finish(requestId, status);
}

/** The id of the request being served, when `startServer` traces it. */
export function currentRequestId(): string | undefined {
  return requestScope.getStore()?.requestId;
}
