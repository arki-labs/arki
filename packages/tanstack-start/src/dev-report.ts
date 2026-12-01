/**
 * The development error report: what a dev error page shows and what its
 * "Copy for agent" button copies. Portable (no Node API): the server pages
 * and the browser error component both build it.
 *
 * The trace types here are the wire shape of `GET /__arki/trace`. They are
 * written once below; `dev-trace-schema.ts` holds the schemas the browser
 * parses the answer with, locked to them by a two-way type test.
 */
import type { Fields } from '@arki/log';
import { serializeError } from '@arki/log';
import { z } from 'zod';

import { is } from '@arki/schema';

/** One log record kept by `devTrace()`. `line` is the record as the JSON formatter writes it. */
export type DevTraceRecord = {
  readonly time: number;
  readonly level: number;
  readonly levelName: string;
  readonly category: string;
  readonly message: string;
  /** The OpenTelemetry trace id, when a tracer was active. */
  readonly traceId?: string;
  readonly line: string;
};

/** The records of one request (or of the process, outside any request), oldest first. */
export type DevTraceRequest = {
  /** The request id, also sent as the `x-request-id` response header. `process` holds records outside any request. */
  readonly requestId: string;
  readonly method?: string;
  readonly path?: string;
  readonly startedAt: number;
  /** The response status, once the response is ready. */
  readonly status?: number;
  /** The highest level seen. */
  readonly level: number;
  /** Records dropped because the request logged more than the limit. */
  readonly dropped: number;
  readonly records: readonly DevTraceRecord[];
};

/** The dev-only path `startServer` serves traces under. */
export const DEV_TRACE_PATH = '/__arki/trace';

/** Records at or above this level mark a request as failed (`error`). */
export const ERROR_LEVEL = 17;

/**
 * Everything one report holds. `error` is a serialized error or failure
 * (`serializeError`, `serializeFailure`); a report on a trace alone has none.
 */
export type DevErrorReport = {
  /** Where the error happened, such as `server boot`, `server request` or `browser render`. */
  readonly where: string;
  readonly request?: { readonly method: string; readonly url: string; readonly requestId?: string };
  readonly error?: Fields;
  /** The server traces that belong to this error. */
  readonly traces: readonly DevTraceRequest[];
  /** More named text blocks, such as the React component stack. */
  readonly extra?: Readonly<Record<string, string>>;
};

/**
 * A report's `error` for whatever a page threw. A value that is not an Error (`throw true`) has no
 * stack, so the report names its type and value; wrapping it in a new Error would report the
 * reporter's own stack as the page's.
 */
export function thrownFields(thrown: unknown): Fields {
  if (thrown instanceof Error) return serializeError(thrown);
  const type = thrown === null ? 'null' : typeof thrown;
  return { name: 'NonErrorThrown', message: `The page threw a non-Error value (${type}): ${describeValue(thrown)}` };
}

function describeValue(value: unknown): string {
  // JSON has no text for these (`JSON.stringify` answers undefined, whatever its type says).
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    // A BigInt, or a cyclic object.
    return typeof value === 'bigint' ? `${value.toString()}n` : `[${typeof value} that JSON cannot hold]`;
  }
}

/** One link of an error's cause chain, as a one-line summary. */
export type CauseLink = { readonly name: string; readonly message: string; readonly code?: string };

const errorLinkSchema = z.object({
  name: z.string().optional(),
  message: z.string().optional(),
  code: z.string().optional(),
  remediation: z.string().optional(),
  cause: z.unknown().optional(),
  causes: z.array(z.unknown()).optional(),
});

/** At most this many links: cause chains are user data and can be cyclic or deep. */
const MAX_LINKS = 20;

/**
 * The error and each of its causes, outermost first. Reads both shapes:
 * `serializeError` nests `cause`, `serializeFailure` lists `causes`.
 */
export function causeChain(error: Fields): readonly CauseLink[] {
  const links: CauseLink[] = [];
  const queue: unknown[] = [error];
  while (queue.length > 0 && links.length < MAX_LINKS) {
    const value = queue.shift();
    if (!is(value, errorLinkSchema)) continue;
    links.push({
      name: value.name ?? 'Error',
      message: value.message ?? '',
      ...(value.code === undefined ? {} : { code: value.code }),
    });
    if (value.cause !== undefined) queue.push(value.cause);
    if (value.causes !== undefined) queue.push(...value.causes);
  }
  return links;
}

/** The fix hint a failure carries (`remediation`), if any. */
export function remediationOf(error: Fields): string | undefined {
  // Widened first: narrowing `Fields` keeps its `Value` member types.
  const value: unknown = error;
  return is(value, errorLinkSchema) ? value.remediation : undefined;
}

/** The deepest cause: usually the one that names the real problem. */
export function rootCause(error: Fields): CauseLink | undefined {
  return causeChain(error).at(-1);
}

/** The OpenTelemetry trace ids seen in the traces, without the all-zero "no tracer" id. */
export function traceIdsOf(traces: readonly DevTraceRequest[]): readonly string[] {
  const ids = new Set<string>();
  for (const trace of traces) {
    for (const record of trace.records) {
      if (record.traceId !== undefined && !/^0+$/.test(record.traceId)) ids.add(record.traceId);
    }
  }
  return [...ids];
}

function linkLine(link: CauseLink): string {
  return `${link.name}${link.code === undefined ? '' : ` [${link.code}]`}: ${link.message}`;
}

function traceHeading(trace: DevTraceRequest): string {
  if (trace.requestId === 'process') return 'Process (outside any request)';
  const status = trace.status === undefined ? '' : ` → ${String(trace.status)}`;
  return `${trace.method ?? ''} ${trace.path ?? ''}${status} (request ${trace.requestId})`.trim();
}

/**
 * The report as Markdown, for pasting into an agent: the cause chain, the
 * fix hint, the request, the full serialized error and every trace record as
 * the JSON line the server logged.
 */
export function formatAgentReport(report: DevErrorReport): string {
  const chain = report.error === undefined ? [] : causeChain(report.error);
  const root = chain.at(-1);
  const fix = report.error === undefined ? undefined : remediationOf(report.error);
  const traceIds = traceIdsOf(report.traces);
  const firstError = report.traces.flatMap(trace => trace.records).find(record => record.level >= ERROR_LEVEL);
  const title = root === undefined ? (firstError?.message ?? report.where) : linkLine(root);
  const out: string[] = [`# Dev error report: ${title}`, '', `- Where: ${report.where}`];
  if (report.request !== undefined) {
    out.push(`- Request: ${report.request.method} ${report.request.url}`);
    if (report.request.requestId !== undefined) out.push(`- Request id: ${report.request.requestId}`);
  }
  if (traceIds.length > 0) out.push(`- OpenTelemetry trace: ${traceIds.join(', ')}`);
  if (chain.length > 0) {
    out.push('', '## Cause chain (outermost first)', '');
    for (const [index, link] of chain.entries()) out.push(`${String(index + 1)}. ${linkLine(link)}`);
  }
  if (fix !== undefined) out.push('', '## Fix hint', '', fix);
  if (report.error !== undefined) out.push('', '## Error', '', '```json', JSON.stringify(report.error, null, 2), '```');
  for (const [name, text] of Object.entries(report.extra ?? {})) {
    out.push('', `## ${name}`, '', '```', text, '```');
  }
  for (const trace of report.traces) {
    out.push('', `## Server log: ${traceHeading(trace)}`, '');
    if (trace.dropped > 0) out.push(`(${String(trace.dropped)} earlier records dropped)`, '');
    out.push('```jsonl', ...trace.records.map(record => record.line), '```');
  }
  return `${out.join('\n')}\n`;
}
