/**
 * `startServer()` is the process's front door. A boot failure must answer
 * 503 without telling the caller why (the cause can name hosts or secrets).
 * Built client files must be served with the right cache: hashed `/assets/`
 * forever, everything else briefly. A `%2F` probe must be a 404, not a 500.
 * The context Start sees must be the one the app built for this request.
 * A hot update must dispose the old app before the new one opens the same
 * resources. With `eager`, a production server boots before its first
 * request, so a boot failure shows at process start.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { defineApp, infra } from '@arki/dot';
import { defineFailure } from '@arki/failure';

import { makeAuthn, makeGateway } from './__fixtures__/start-app';
import { tanstackStart } from './dot';
import { startServer } from './start-server';

function makeApp(extra = infra({ name: 'extra' })) {
  const { authn, calls } = makeAuthn();
  const { gateway } = makeGateway();
  const start = tanstackStart({
    needs: { rpc: gateway.provides.api, auth: authn.provides.auth },
    session: ({ auth }, request) => auth.principal(request.headers),
    rpc: ({ rpc }, request) => rpc.client(request.headers),
  });
  return { app: defineApp('shop').infra(authn).infra(gateway).infra(extra).entrypoints(start), calls };
}

const page = (user = 'ada') => new Request('https://shop.example/digest', { headers: { 'x-user': user } });
const ok = () => new Response('page');

describe('startServer() boot failure', () => {
  it('answers 503 and keeps the cause out of the body', async () => {
    const broken = infra({
      name: 'extra',
      boot() {
        throw new Error('cannot reach postgres://admin:hunter2@db');
      },
    });
    let handled = 0;
    const server = startServer(makeApp(broken).app, {
      handler: () => {
        handled += 1;
        return ok();
      },
    });

    const response = await server.fetch(page());
    const body = await response.text();
    expect(response.status).toBe(503);
    expect(body).not.toContain('hunter2');
    expect(JSON.parse(body)).toEqual({
      error: { code: 'tanstack_start.unavailable', message: 'Service temporarily unavailable' },
    });
    expect(handled).toBe(0);
  });
});

// WHY: an app whose entrypoints depend on the env (a web role without the job worker) is built from
// the env. `vite build` loads the server entry without that env, so the app must be built at boot.
describe('startServer() app built at boot', () => {
  it('builds the app on the first request, once, and not when the server is created', async () => {
    let builds = 0;
    const server = startServer(
      () => {
        builds += 1;
        return makeApp().app;
      },
      { handler: ok },
    );
    expect(builds).toBe(0);

    const first = await server.fetch(page());
    const second = await server.fetch(page());
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(builds).toBe(1);
  });

  it('answers 503 without the cause when the build throws', async () => {
    const server = startServer(
      () => {
        throw new Error('ROLE=web must not hold SECRET_KEY=hunter2');
      },
      { handler: ok },
    );

    const response = await server.fetch(page());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('hunter2');
  });
});

describe('startServer() context', () => {
  it('passes the request context to the Start handler', async () => {
    const seen: unknown[] = [];
    const { app } = makeApp();
    const server = startServer(app, {
      handler: async (_request, { context }) => {
        seen.push({
          keys: new Set(Object.keys(context)),
          rpc: context.rpc,
          session: await context.session(),
          hasRpcService: typeof context.services.api.handle === 'function',
          requestId: typeof context.requestId,
        });
        return ok();
      },
    });

    const request = page('ada');
    const response = await server.fetch(request);
    expect(await response.text()).toBe('page');
    expect(seen).toEqual([
      {
        keys: new Set(['services', 'rpc', 'session', 'requestId', 'signal']),
        rpc: { caller: 'ada' },
        session: { user: { id: 'ada' } },
        hasRpcService: true,
        requestId: 'string',
      },
    ]);
  });

  it('memoizes the session within a request only', async () => {
    const { app, calls } = makeApp();
    const server = startServer(app, {
      handler: async (_request, { context }) => {
        await context.session();
        await context.session();
        return ok();
      },
    });
    await server.fetch(page('ada'));
    await server.fetch(page('bob'));
    expect(calls.principal).toBe(2);
  });

  it('hands Start the request signal', async () => {
    const signals: AbortSignal[] = [];
    const server = startServer(makeApp().app, {
      handler: (_request, { context }) => {
        signals.push(context.signal);
        return ok();
      },
    });
    const request = page();
    await server.fetch(request);
    expect(signals[0]).toBe(request.signal);
  });
});

describe('startServer() client files', () => {
  let dir = '';
  let client = new URL('file:///');

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'start-client-'));
    await mkdir(path.join(dir, 'assets'));
    await writeFile(path.join(dir, 'assets', 'app-1a2b.js'), 'export {};');
    await writeFile(path.join(dir, 'favicon.ico'), 'icon');
    client = pathToFileURL(`${dir}/`);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function serve() {
    let handled = 0;
    const server = startServer(makeApp().app, {
      client,
      handler: () => {
        handled += 1;
        return ok();
      },
    });
    return { server, handled: () => handled };
  }

  it('caches hashed files under /assets/ forever', async () => {
    const { server, handled } = serve();
    const response = await server.fetch(new Request('https://shop.example/assets/app-1a2b.js'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('Content-Type')).toBe('application/javascript; charset=utf-8');
    expect(await response.text()).toBe('export {};');
    expect(handled()).toBe(0);
  });

  it('caches other files for an hour, since they keep their names across deploys', async () => {
    const { server } = serve();
    const response = await server.fetch(new Request('https://shop.example/favicon.ico'));
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
  });

  it('answers 404 to an encoded-slash probe instead of crashing', async () => {
    const { server, handled } = serve();
    const response = await server.fetch(new Request('https://shop.example/assets/..%2F..%2Fetc%2Fpasswd.js'));
    expect(response.status).toBe(404);
    expect(handled()).toBe(0);
  });

  it('falls through to Start for a missing file and for page paths', async () => {
    const { server, handled } = serve();
    await server.fetch(new Request('https://shop.example/assets/missing.js'));
    await server.fetch(page());
    expect(handled()).toBe(2);
  });
});

/** A plugin that records when the app starts. */
const booting = (events: string[]) =>
  infra({
    name: 'extra',
    start() {
      events.push('start');
    },
  });

describe('startServer() eager', () => {
  it('boots the app before the first request when eager', async () => {
    const events: string[] = [];
    startServer(makeApp(booting(events)).app, { eager: true, handler: ok });
    await vi.waitFor(() => expect(events).toEqual(['start']));
  });

  it('waits for the first request otherwise', async () => {
    const events: string[] = [];
    const server = startServer(makeApp(booting(events)).app, { handler: ok });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(events).toEqual([]);
    await server.fetch(page());
    expect(events).toEqual(['start']);
  });
});

describe('startServer() hot replace', () => {
  it('disposes the old app before the new one starts', async () => {
    const events: string[] = [];
    const lifecycle = (label: string) =>
      infra({
        name: 'extra',
        start() {
          events.push(`start:${label}`);
        },
        async dispose() {
          await new Promise(resolve => setTimeout(resolve, 20));
          events.push(`dispose:${label}`);
        },
      });
    const data: Record<string, unknown> = {};
    const disposers: ((data: Record<string, unknown>) => void)[] = [];
    const hot = {
      data,
      dispose: (callback: (data: Record<string, unknown>) => void) => {
        disposers.push(callback);
      },
    };

    const first = startServer(makeApp(lifecycle('a')).app, {
      hot,
      handler: ok,
    });
    await first.fetch(page());
    for (const dispose of disposers) dispose(data);

    const second = startServer(makeApp(lifecycle('b')).app, { hot, handler: ok });
    const response = await second.fetch(page());

    expect(response.status).toBe(200);
    expect(events).toEqual(['start:a', 'dispose:a', 'start:b']);
    const stale = await first.fetch(page());
    expect(stale.status).toBe(503);
  });
});

describe('startServer() identity lookups', () => {
  const Refused = defineFailure('test.refused', { status: 401, message: 'Sign in to continue.' });
  const serverWhere = (lookup: () => never) => {
    const { authn } = makeAuthn();
    const { gateway } = makeGateway();
    const start = tanstackStart({
      needs: { auth: authn.provides.auth },
      session: () => null,
      rpc: lookup,
    });
    let handled = 0;
    const server = startServer(defineApp('shop').infra(authn).infra(gateway).entrypoints(start), {
      handler: () => {
        handled += 1;
        return ok();
      },
    });
    return { server, handled: () => handled };
  };

  it('answers a failure thrown by an identity lookup with its own status and code', async () => {
    const { server, handled } = serverWhere(() => {
      // A failure is a value, not an Error: this proves a lookup that throws one is still answered by its status.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw Refused();
    });
    const response = await server.fetch(page());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { code: 'test.refused', message: 'Sign in to continue.' } });
    expect(handled()).toBe(0);
  });

  it('masks any other throw as a typed 500', async () => {
    const { server } = serverWhere(() => {
      throw new Error('session store at redis://:hunter2@kv is down');
    });
    const response = await server.fetch(page());
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain('hunter2');
    expect(JSON.parse(text)).toEqual({ error: { code: 'tanstack_start.internal', message: 'Internal Server Error' } });
  });
});
