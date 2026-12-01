/**
 * Browser side of `devTrace()`: reads `GET /__arki/trace` from the dev server.
 * Portable. Used by the error component and the devtools "Server trace" panel.
 */
import { isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import type { DevTraceRequest } from './dev-report.js';
import { DEV_TRACE_PATH, ERROR_LEVEL } from './dev-report.js';
import { devTraceListSchema } from './dev-trace-schema.js';

/**
 * The server's recent requests, newest first. `undefined` when the server
 * keeps no trace: `startServer` got no `trace`, or this is not a dev server.
 */
export async function fetchServerTraces(signal?: AbortSignal): Promise<readonly DevTraceRequest[] | undefined> {
  let response: Response;
  try {
    response = await fetch(DEV_TRACE_PATH, { signal: signal ?? null, headers: { accept: 'application/json' }, cache: 'no-store' });
  } catch {
    return undefined;
  }
  if (!response.ok || response.headers.get('content-type')?.includes('application/json') !== true) return undefined;
  const list = parse(devTraceListSchema, await response.json());
  return isFailure(list) ? undefined : list.requests;
}

/**
 * Requests that logged an error since `since` (epoch ms), newest first. A
 * page's own SSR request starts after navigation start, so pass
 * `performance.timeOrigin` to get the server errors behind this page.
 */
export function failedSince(requests: readonly DevTraceRequest[], since: number): readonly DevTraceRequest[] {
  return requests.filter(
    request => request.requestId !== 'process' && request.startedAt >= since && request.level >= ERROR_LEVEL,
  );
}
