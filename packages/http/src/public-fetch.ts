import type { Agent as UndiciAgent, fetch as undiciFetch } from 'undici/index.js';
import ipaddr from 'ipaddr.js';

import { invariant, isFailure } from '@arki/failure';

import { HTTP_ERROR_CODES, HttpConfigError } from './error.js';

import {
  NetworkFailure,
  RedirectLimit,
  RequestCancelled,
  RequestTimeout,
  ResponseTooLarge,
  UnsafeUrl,
} from './failures.js';

export {
  NetworkFailure,
  PUBLIC_FETCH_FAILURES,
  RedirectLimit,
  RequestCancelled,
  RequestTimeout,
  ResponseTooLarge,
  UnsafeUrl,
} from './failures.js';

/**
 * The two network calls a public fetch makes. Production uses the system
 * resolver and undici; a test passes fakes here and every address check
 * (literal IP, DNS answer, each redirect hop) still runs for real.
 */
export type PublicFetchTransport = {
  lookup: (hostname: string) => Promise<readonly { address: string; family: number }[]>;
  fetch: typeof undiciFetch;
};

/**
 * The system resolver and undici, loaded on first use: this module's top
 * level has no `node:` import, so the pure checks (`validatePublicURL`) also
 * load in a browser bundle that shares a schema with the server.
 */
export const systemTransport: PublicFetchTransport = {
  lookup: async hostname => {
    const dns = await import('node:dns/promises');
    return dns.lookup(hostname, { all: true });
  },
  fetch: async (input, init) => {
    const undici = await import('undici/index.js');
    return undici.fetch(input, init);
  },
};

/** The env variable that lists hosts the guard lets through even at a private address (tests only). */
export const FETCH_ALLOW_HOSTS_ENV = 'FETCH_ALLOW_HOSTS';

/**
 * Hosts (`host:port`, comma separated, from `FETCH_ALLOW_HOSTS`) that skip the private-address
 * checks. It exists so an end-to-end test can fetch from a feed server on the same machine. It
 * throws in production, so a misset variable can never open the guard; call it at boot to fail early.
 * Only the exact `host:port` listed is allowed; every other private address is still refused.
 */
export function fetchAllowedHosts(
  env: Readonly<Record<string, string | undefined>> = typeof process === 'undefined' ? {} : process.env,
): ReadonlySet<string> {
  const listed = (env[FETCH_ALLOW_HOSTS_ENV] ?? '')
    .split(',')
    .map(host => host.trim().toLowerCase())
    .filter(host => host !== '');
  if (listed.length > 0 && env['NODE_ENV'] === 'production')
    throw new HttpConfigError({
      code: HTTP_ERROR_CODES.allowHostsInProduction,
      message: `${FETCH_ALLOW_HOSTS_ENV} is for tests only; refusing to run in production.`,
      remediation: `Unset ${FETCH_ALLOW_HOSTS_ENV} in production, or run the test with another NODE_ENV.`,
    });
  return new Set(listed);
}

function isAllowedHost(url: URL) {
  return fetchAllowedHosts().has(url.host.toLowerCase());
}

export function isPublicAddress(address: string) {
  try {
    return ipaddr.process(address).range() === 'unicast';
  } catch {
    return false;
  }
}
/**
 * The URL must be http(s) at a public address. `user:pass@` is refused unless
 * `allowCredentials` is set (private feeds use it; `safeFetchBytes` then sends
 * it as a Basic `Authorization` header). A refusal returns {@link UnsafeUrl}, whose message
 * never carries the URL itself.
 */
export function validatePublicURL(value: string, options: { allowCredentials?: boolean } = {}): URL | ReturnType<typeof UnsafeUrl> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return UnsafeUrl({ reason: 'invalid_url' });
  }
  const hasCredentials = url.username !== '' || url.password !== '';
  if (!['http:', 'https:'].includes(url.protocol) || (hasCredentials && !options.allowCredentials))
    return UnsafeUrl({ reason: 'scheme_or_credentials' });
  const host = url.hostname.replaceAll(/^\[|\]$/g, '');
  if (ipaddr.isValid(host) && !isPublicAddress(host) && !isAllowedHost(url))
    return UnsafeUrl({ reason: 'private_address' });
  return url;
}

/** `user:pass@` from a URL as a Basic `Authorization` value (UTF-8, percent-decoding undone). */
function basicAuthorization(url: URL): string {
  const pair = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  return `Basic ${btoa(String.fromCodePoint(...new TextEncoder().encode(pair)))}`;
}
/** One request through the guard: the URL is already checked and carries no credentials. */
type PinnedRequest = {
  readonly url: URL;
  readonly method: string;
  readonly headers: Record<string, string>;
  /** Sent on every hop, also after a redirect to another origin drops `headers`. */
  readonly userAgent: string | undefined;
  readonly body: string | Uint8Array<ArrayBuffer> | undefined;
  readonly signal: AbortSignal | undefined;
  readonly maxBytes: number;
  readonly transport: PublicFetchTransport;
};

/** Rejects once `signal` aborts (at once when it already has), with its reason when that is an error. */
function untilAborted(signal: AbortSignal): Promise<never> {
  const reason = (): Error => (signal.reason instanceof Error ? signal.reason : new Error('Fetch aborted.'));
  return new Promise<never>((_, reject) => {
    if (signal.aborted) reject(reason());
    else signal.addEventListener('abort', () => reject(reason()), { once: true });
  });
}

/**
 * The guard itself, shared by {@link safeFetchBytes} and {@link publicFetch}: every hop resolves
 * the host, refuses any private answer, pins the connection to the checked address, and follows a
 * redirect only to another public URL; each refusal returns {@link UnsafeUrl}. The body is
 * read here, under `maxBytes`, because the pinned connection is closed before this returns.
 * Network, DNS and abort errors are outside outcomes: they return {@link NetworkFailure},
 * {@link RequestTimeout} or {@link RequestCancelled}, with the original error as the cause.
 */
async function fetchPinned(request: PinnedRequest): Promise<PublicFetchResult | PublicFetchFailure> {
  try {
    return await fetchPinnedHops(request);
  } catch (error) {
    const { signal } = request;
    // The deadline and the caller's abort name themselves, whether the signal or the transport raised them.
    const name = signal?.aborted === true && signal.reason instanceof Error ? signal.reason.name : errorName(error);
    if (name === 'TimeoutError') return RequestTimeout({ cause: error });
    if (name === 'AbortError' || signal?.aborted === true) return RequestCancelled({ cause: error });
    return NetworkFailure({ cause: error });
  }
}

const errorName = (error: unknown): string => (error instanceof Error ? error.name : '');

/** A completed public fetch: the whole body, the final status and headers, and the final URL. */
export type PublicFetchResult = {
  readonly bytes: Uint8Array;
  readonly status: number;
  readonly headers: Headers;
  readonly url: string;
};

/** Every outcome of a public fetch except success. */
export type PublicFetchFailure =
  | ReturnType<typeof UnsafeUrl>
  | ReturnType<typeof RedirectLimit>
  | ReturnType<typeof ResponseTooLarge>
  | ReturnType<typeof NetworkFailure>
  | ReturnType<typeof RequestTimeout>
  | ReturnType<typeof RequestCancelled>;

type ResolvedAddress = Awaited<ReturnType<PublicFetchTransport['lookup']>>[number];

/** The most redirects a fetch follows. The next one is refused with `RedirectLimit`. Every hop still passes the public-address guard. */
const maxRedirects = 10;

/** The most addresses of one host a hop tries before it gives up. */
const maximumConnectAttempts = 4;

/**
 * The order to try a host's checked addresses in: the families take turns, starting with the resolver's
 * first choice (RFC 8305), so a machine without working IPv6 reaches the host on its second try.
 */
function connectOrder(addresses: readonly ResolvedAddress[]): readonly ResolvedAddress[] {
  const first = addresses.filter(address => address.family === addresses[0]?.family);
  const other = addresses.filter(address => address.family !== addresses[0]?.family);
  const turns = first.flatMap((address, index) => [address, ...other.slice(index, index + 1)]);
  return [...turns, ...other.slice(first.length)].slice(0, maximumConnectAttempts);
}

/** An undici agent that can only connect to this one checked address. */
function pinnedAgent(Agent: typeof UndiciAgent, address: ResolvedAddress | undefined): UndiciAgent {
  invariant(address !== undefined, 'A pinned connection needs an address.');
  return new Agent({
    connect: {
      autoSelectFamily: false,
      lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
    },
  });
}

/** Error codes of a TCP connection that was never opened. */
const connectErrorCodes: ReadonlySet<string> = new Set([
  'EADDRNOTAVAIL',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Whether a fetch error, or a cause of it, says the connection never opened. */
function neverConnected(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause)
    if ('code' in cause && typeof cause.code === 'string' && connectErrorCodes.has(cause.code)) return true;
  return false;
}

async function fetchPinnedHops(request: PinnedRequest): Promise<PublicFetchResult | PublicFetchFailure> {
  const { transport, signal, maxBytes } = request;
  const { userAgent } = request;
  let { url, method, headers, body } = request;
  // Explicit package entry avoids Bun's undici shim, which drops dispatcher options.
  const { Agent } = await import('undici/index.js');
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const host = url.hostname.replaceAll(/^\[|\]$/g, '');
    const addresses = await (signal === undefined
      ? transport.lookup(host)
      : Promise.race([transport.lookup(host), untilAborted(signal)]));
    if (addresses.length === 0 || (!addresses.every(a => isPublicAddress(a.address)) && !isAllowedHost(url)))
      return UnsafeUrl({ reason: 'private_address' });
    // Resolve once and pin the connection; a second DNS answer must never select a private address.
    const candidates = connectOrder(addresses);
    let attempt = 0;
    // Closed gracefully once its body is read to the end; destroyed when the body is abandoned.
    let drained = false;
    let agent = pinnedAgent(Agent, candidates[attempt]);
    try {
      const send = () =>
        transport.fetch(url, {
          dispatcher: agent,
          method,
          body,
          headers: userAgent === undefined ? headers : { ...headers, 'user-agent': userAgent },
          redirect: 'manual',
          signal,
        });
      const connect = async (): ReturnType<typeof send> => {
        try {
          return await send();
        } catch (error) {
          // Only a connection that never opened moves on: nothing was sent, so a POST is not repeated.
          if (attempt + 1 >= candidates.length || signal?.aborted === true || !neverConnected(error)) throw error;
          await agent.destroy();
          attempt++;
          agent = pinnedAgent(Agent, candidates[attempt]);
          return connect();
        }
      };
      const response = await connect();
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) return RedirectLimit();
        const next = validatePublicURL(new URL(location, url).href);
        if (isFailure(next)) return next;
        if (next.origin !== url.origin) headers = {};
        // Like a browser: 301/302/303 turn a POST into a GET and drop its body; 307/308 replay it.
        if ([301, 302, 303].includes(response.status) && method !== 'GET' && method !== 'HEAD') {
          method = 'GET';
          body = undefined;
        }
        url = next;
        continue;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.length;
        if (size > maxBytes) {
          return ResponseTooLarge();
        }
        chunks.push(chunk);
      }
      drained = true;
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return {
        bytes,
        status: response.status,
        headers: new Headers([...response.headers.entries()]),
        url: url.href,
      };
    } finally {
      // destroy() right after a bodiless HTTP/2 answer (304, 204) left undici's client counting the request
      // as open, and under Bun its late stream close failed an internal assert as an uncaught exception that
      // ended the process. close() waits for undici to finish the request first. A body left unread (a
      // redirect, the size cap, an error) is still cut off with destroy().
      await (drained ? agent.close() : agent.destroy());
    }
  }
  return RedirectLimit();
}

/**
 * Fetch `value` through the guard and return the whole body, or a failure from
 * {@link PublicFetchFailure}: a refused URL, too many redirects, a body over `maxBytes`, a network
 * error, a timeout or a cancellation. It never throws for those outcomes.
 */
export async function safeFetchBytes(
  value: string,
  options: {
    maxBytes?: number;
    headers?: Record<string, string>;
    timeoutMs?: number;
    method?: string;
    body?: string;
    /** Accept `user:pass@` in `value`; it is stripped from the request URL and sent as a Basic `Authorization` header. */
    allowCredentials?: boolean;
    /** The `User-Agent` of every hop. Unlike `headers`, it is kept on a redirect to another origin: it names the caller, it is no secret. */
    userAgent?: string;
    transport?: PublicFetchTransport;
  } = {},
) {
  const checked = validatePublicURL(value, { allowCredentials: options.allowCredentials });
  if (isFailure(checked)) return checked;
  let url = checked;
  let headers = options.headers ?? {};
  if (url.username !== '' || url.password !== '') {
    // The header travels with the other headers: a cross-origin redirect drops it.
    headers = { ...headers, authorization: basicAuthorization(url) };
    url = new URL(url.href);
    url.username = '';
    url.password = '';
  }
  return fetchPinned({
    url,
    method: options.method ?? 'GET',
    headers,
    userAgent: options.userAgent,
    body: options.body,
    signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    maxBytes: options.maxBytes ?? 10_000_000,
    transport: options.transport ?? systemTransport,
  });
}

/** The caller's signal, if any, bounded by a timeout. */
function withTimeout(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
}

/** Statuses whose response must have no body; `new Response(bytes, { status })` throws for them. */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * A `fetch` that reaches public addresses only, for server code that calls URLs it does not fully
 * control: `createClient(contracts, { baseUrl, fetch: publicFetch() })`. Each hop is resolved,
 * checked and pinned, as in {@link safeFetchBytes}; a private address or a redirect to one is refused.
 *
 * A `fetch` must return a `Response` or reject, so a refusal rejects the way `fetch` does for a
 * network error: with a `TypeError` whose `cause` is the failure ({@link UnsafeUrl},
 * {@link RedirectLimit}, {@link ResponseTooLarge}, {@link NetworkFailure} or {@link RequestTimeout}).
 * `createClient` turns it into a returned `NetworkFailure`; find the reason with `findCause`.
 * A caller abort rejects with the signal's reason, as `fetch` does.
 *
 * The response is buffered (at most `maxBytes`, default 10 MB) before it is returned, so a
 * streaming body arrives whole. Every request, body included, must finish within `timeoutMs`
 * (default 30 s), so a slow server cannot hold a connection open. Credentials in the URL are
 * refused; send them as a header.
 */
export function publicFetch(options: { maxBytes?: number; timeoutMs?: number; transport?: PublicFetchTransport } = {}) {
  return async (input: string, init: RequestInit = {}): Promise<Response> => {
    const body =
      init.body === undefined || init.body === null || typeof init.body === 'string'
        ? (init.body ?? undefined)
        : new Uint8Array(await new Response(init.body).arrayBuffer());
    const url = validatePublicURL(input);
    const signal = withTimeout(init.signal ?? undefined, options.timeoutMs ?? 30_000);
    const result = isFailure(url)
      ? url
      : await fetchPinned({
          url,
          method: init.method ?? 'GET',
          headers: Object.fromEntries(new Headers(init.headers)),
          userAgent: undefined,
          body,
          signal,
          maxBytes: options.maxBytes ?? 10_000_000,
          transport: options.transport ?? systemTransport,
        });
    if (isFailure(result)) {
      if (RequestCancelled.is(result)) throw signal.reason;
      // A fetch network error is a TypeError by the Fetch standard; its `cause` is the coded failure.
      throw new TypeError(result.message, { cause: result });
    }
    return new Response(NULL_BODY_STATUSES.has(result.status) ? null : result.bytes, {
      status: result.status,
      headers: result.headers,
    });
  };
}
