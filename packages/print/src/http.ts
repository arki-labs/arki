/**
 * One HTTP call to a partner, shared by the partner clients the way `@arki/mail` shares `postJson`.
 * It owns only transport facts: timeout, span, the uncertain outcome and reading the answer through
 * a schema. Each client owns its URLs, bodies and answer schemas.
 */
import type { z } from 'zod';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { prettifyError } from 'zod';

import { isFailure } from '@arki/failure';
import { getLogger } from '@arki/log';

import type { FetchFn, PrintPartner } from './types.js';
import { PrintOrderNotFound, PrintRejected, PrintUncertain, PrintUnexpectedAnswer } from './failures.js';

export const log = getLogger('arki:print');

const DEFAULT_TIMEOUT_MS = 30_000;

/** The partner's HTTP status and its body, parsed as JSON when it was JSON. */
export type PartnerAnswer = { readonly status: number; readonly body: unknown };

export type PartnerCall = {
  readonly partner: PrintPartner;
  /** Short name for logs, spans and failures, such as `quote` or `createOrder`. */
  readonly operation: string;
  readonly fetch: FetchFn;
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Sent as JSON. */
  readonly json?: unknown;
  /** Sent as `application/x-www-form-urlencoded`. */
  readonly form?: URLSearchParams;
  readonly timeoutMs?: number;
};

/** Sends one request. Never throws: a transport fault is `PrintUncertain`. */
export async function callPartner(call: PartnerCall) {
  const span = trace.getTracer('@arki/print').startSpan(`print.${call.partner}.${call.operation}`, {
    attributes: { 'print.partner': call.partner, 'print.operation': call.operation, 'http.request.method': call.method },
  });
  try {
    const answer = await send(call);
    if (isFailure(answer)) {
      span.setAttribute('failure.code', answer.code);
      span.setStatus({ code: SpanStatusCode.ERROR, message: answer.code });
    } else {
      span.setAttribute('http.response.status_code', answer.status);
    }
    return answer;
  } finally {
    span.end();
  }
}

async function send(call: PartnerCall) {
  const headers: Record<string, string> = { Accept: 'application/json', ...call.headers };
  let body: string | undefined;
  if (call.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(call.json);
  } else if (call.form !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = call.form.toString();
  }
  log.debug('{partner} {operation} {method} {url}', {
    partner: call.partner,
    operation: call.operation,
    method: call.method,
    url: call.url,
  });
  let status: number;
  let text: string;
  try {
    const response = await call.fetch(call.url, {
      method: call.method,
      headers,
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(call.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : error instanceof Error && error.name === 'AbortError' ? 'aborted' : 'network';
    log.warn('{partner} {operation} did not finish: {reason}', { partner: call.partner, operation: call.operation, reason });
    return PrintUncertain({ partner: call.partner, operation: call.operation, reason });
  }
  log.debug('{partner} {operation} answered {status}', { partner: call.partner, operation: call.operation, status });
  return { status, body: readJson(text) } satisfies PartnerAnswer;
}

/** The body as JSON, or the text itself when it is not JSON. */
export function readJson(text: string): unknown {
  if (text.trim() === '') return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return text;
  }
}

const MAX_DETAIL = 500;

/** A refusal (HTTP >= 400) as `PrintRejected`; 429 and 5xx are retryable. */
export function rejected(call: Pick<PartnerCall, 'partner' | 'operation'>, answer: PartnerAnswer) {
  const detail = answer.body === undefined ? undefined : (typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)).slice(0, MAX_DETAIL);
  return PrintRejected({
    partner: call.partner,
    operation: call.operation,
    retryable: answer.status === 429 || answer.status >= 500,
    upstreamStatus: answer.status,
    ...(detail === undefined ? {} : { detail }),
  });
}

/**
 * Reads a successful answer through `schema`. A refusal is `PrintRejected`, a 404 on an order is
 * `PrintOrderNotFound` when `orderId` is given, and a body that does not match is
 * `PrintUnexpectedAnswer`.
 */
export function readAnswer<Schema extends z.ZodType>(
  call: Pick<PartnerCall, 'partner' | 'operation'>,
  answer: PartnerAnswer,
  schema: Schema,
  orderId?: string,
) {
  if (answer.status === 404 && orderId !== undefined) return PrintOrderNotFound({ partner: call.partner, id: orderId });
  if (answer.status >= 400 || answer.status < 200) return rejected(call, answer);
  return readBody(call, answer.body, schema);
}

/** Parses a partner body that already arrived (an answer or a webhook) through `schema`. */
export function readBody<Schema extends z.ZodType>(
  call: Pick<PartnerCall, 'partner' | 'operation'>,
  body: unknown,
  schema: Schema,
) {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  return PrintUnexpectedAnswer({ partner: call.partner, operation: call.operation, detail: prettifyError(result.error) });
}
