/**
 * Dev diagnostics. When the app breaks in development, the developer must see
 * why in the browser, not a bare "Service temporarily unavailable": the root
 * cause, the fix hint and every log line of the failing request, plus a report
 * to paste into an agent. Log lines of two requests must never mix, or the
 * report blames the wrong request. Production must never expose any of it, so
 * `trace` is refused there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defineApp, infra } from '@arki/dot';
import { configure, getLogger } from '@arki/log';
import { asyncContext } from '@arki/log/node';

import { makeAuthn, makeGateway } from './__fixtures__/start-app';
import { devTraceListSchema, devTraceRequestSchema } from './dev-trace-schema';
import { tanstackStart } from './dot';
import { withServerErrorOverlay } from './server-error-overlay';
import type { DevTrace } from './start-server';
import { devTrace, startServer } from './start-server';

const ROOT_CAUSE = '`google` is enabled but `runtime().providers.google` lacks clientId or clientSecret.';

function makeApp(extra = infra({ name: 'extra' })) {
  const { authn } = makeAuthn();
  const { gateway } = makeGateway();
  const start = tanstackStart({
    needs: { rpc: gateway.provides.api, auth: authn.provides.auth },
    session: ({ auth }, request) => auth.principal(request.headers),
    rpc: ({ rpc }, request) => rpc.client(request.headers),
  });
  return defineApp('shop').infra(authn).infra(gateway).infra(extra).entrypoints(start);
}

const brokenAuth = () =>
  infra({
    name: 'extra',
    boot() {
      throw new Error(ROOT_CAUSE);
    },
  });

const request = (path: string, accept: string) =>
  new Request(`https://shop.example${path}`, { headers: { accept, 'x-user': 'ada' } });

let trace: DevTrace;
beforeEach(() => {
  trace = devTrace();
  configure(
    { context: asyncContext(), channels: { trace }, default: { level: 'debug', channels: ['trace'] } },
    { owner: import.meta.url },
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('startServer({ trace }) boot failure', () => {
  it('shows a browser the root cause, the copy button and the boot log', async () => {
    const server = startServer(makeApp(brokenAuth()), { trace, handler: () => new Response('page') });

    const response = await server.fetch(request('/digest', 'text/html,application/xhtml+xml'));
    const html = await response.text();

    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(html).toContain('App failed to boot');
    expect(html).toContain('`google` is enabled');
    expect(html).toContain('Copy for agent');
    // The Dot lifecycle line names the failing unit: the trace must hold it.
    const requestId = response.headers.get('x-request-id') ?? '';
    const served = trace.request(requestId);
    expect(served?.status).toBe(503);
    expect(served?.records.map(record => record.category)).toContain('arki:dot:lifecycle');
  });

  it('answers a JSON caller with the cause and an agent report', async () => {
    const server = startServer(makeApp(brokenAuth()), { trace, handler: () => new Response('page') });

    const response = await server.fetch(request('/api/rpc/digest', 'application/json'));
    const body: unknown = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      error: {
        code: 'tanstack_start.unavailable',
        debug: { cause: { name: 'Error', message: ROOT_CAUSE } },
      },
    });
    expect(JSON.stringify(body)).toContain('# Dev error report');
  });
});

describe('startServer({ trace }) request log', () => {
  it('keeps each request’s log lines under its own id, also sent as x-request-id', async () => {
    const log = getLogger('arki:test');
    const seen: string[] = [];
    const server = startServer(makeApp(), {
      trace,
      handler: async (incoming, { context }) => {
        seen.push(context.requestId);
        log.info('loader ran for {path}', { path: new URL(incoming.url).pathname });
        await Promise.resolve();
        log.warn('slow query');
        return new Response('page');
      },
    });

    const [first, second] = await Promise.all([
      server.fetch(request('/one', 'text/html')),
      server.fetch(request('/two', 'text/html')),
    ]);
    const firstId = first.headers.get('x-request-id') ?? '';
    const secondId = second.headers.get('x-request-id') ?? '';
    expect(seen).toEqual([firstId, secondId]);

    const oneResponse = await server.fetch(request(`/__arki/trace/${firstId}`, '*/*'));
    const one = devTraceRequestSchema.parse(await oneResponse.json());
    expect(one).toMatchObject({ method: 'GET', path: '/one', status: 200 });
    // The first request also boots the app, so its trace starts with the Dot lifecycle lines.
    const own = one.records.filter(record => record.category === 'arki:test');
    expect(own.map(record => record.message)).toEqual(['loader ran for /one', 'slow query']);

    const listResponse = await server.fetch(request('/__arki/trace', '*/*'));
    const list = devTraceListSchema.parse(await listResponse.json());
    expect(list.requests.map(entry => entry.path)).toEqual(expect.arrayContaining(['/one', '/two']));
  });

  it('answers an unknown request id with 404', async () => {
    const server = startServer(makeApp(), { trace, handler: () => new Response('page') });
    const response = await server.fetch(request('/__arki/trace/nope', '*/*'));
    expect(response.status).toBe(404);
  });

  it('lets the thrown-error overlay show and copy the request log', async () => {
    const log = getLogger('arki:test');
    const server = startServer(makeApp(), {
      trace,
      handler: withServerErrorOverlay(() => {
        log.info('before the crash');
        throw new Error('loader exploded');
      }, { trace }),
    });

    const response = await server.fetch(request('/digest', 'text/html'));
    const html = await response.text();

    expect(response.status).toBe(500);
    expect(html).toContain('loader exploded');
    expect(html).toContain('before the crash');
    expect(html).toContain('Copy for agent');
  });
});

describe('startServer() without trace', () => {
  it('adds no header and serves no trace path', async () => {
    const paths: string[] = [];
    const server = startServer(makeApp(), {
      handler: incoming => {
        paths.push(new URL(incoming.url).pathname);
        return new Response('page');
      },
    });

    const response = await server.fetch(request('/__arki/trace', '*/*'));
    expect(response.headers.get('x-request-id')).toBeNull();
    expect(paths).toEqual(['/__arki/trace']);
  });

  it('is refused in production, where it would leak causes and log lines', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => startServer(makeApp(), { trace })).toThrow(/only outside production/);
  });
});
