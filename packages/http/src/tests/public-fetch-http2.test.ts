/**
 * publicFetch over a real HTTP/2 connection, answered with no body (304 Not Modified, 204 No Content).
 *
 * WHY: a feed poll sends `If-None-Match` and a CDN answers 304 over HTTP/2. publicFetch used to destroy its
 * pinned Agent as soon as the response was read. With no body there is nothing to read, so under Bun the
 * Agent was destroyed while undici's HTTP/2 client still counted the request as open, and the stream's late
 * `close` failed undici's `assert(client[kPending] === 0)` from an event callback: an uncaught exception that
 * ended the whole process. A body read to its end now closes the Agent gracefully instead.
 *
 * Node never showed it; Bun did, every time. Run this file under Bun to guard the bug itself:
 *   bun --bun vitest run src/tests/public-fetch-http2.test.ts
 *
 * Real objects: a local HTTPS HTTP/2 server (`node:http2`, a test-only self-signed certificate) and the real
 * undici. Loopback is let through by `FETCH_ALLOW_HOSTS`, as tests do; nothing in publicFetch is replaced.
 */
import { readFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import type { Http2SecureServer } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FETCH_ALLOW_HOSTS_ENV, publicFetch } from '../public-fetch.js';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));

let server: Http2SecureServer;
let origin: string;
const uncaught: unknown[] = [];
const recordUncaught = (error: unknown) => uncaught.push(error);

beforeAll(async () => {
  server = createSecureServer(
    { key: fixture('localhost-key.pem'), cert: fixture('localhost-cert.pem') },
    (request, response) => {
      const status = Number(new URL(request.url, 'https://localhost').searchParams.get('status') ?? '200');
      response.writeHead(status, { etag: '"v1"' });
      if (status === 200) response.end('feed');
      else response.end();
    },
  );
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  origin = `https://127.0.0.1:${port}`;
  vi.stubEnv(FETCH_ALLOW_HOSTS_ENV, `127.0.0.1:${port}`);
  // The certificate is self-signed and publicFetch takes no CA option; only this test process trusts it.
  vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
  process.on('uncaughtException', recordUncaught);
});

// Each case answers only for the uncaught errors its own fetch caused.
beforeEach(() => {
  uncaught.length = 0;
});

afterAll(async () => {
  process.off('uncaughtException', recordUncaught);
  vi.unstubAllEnvs();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

/** Waits past undici's late stream events, where the crash was thrown. */
const settle = () => new Promise(resolve => setTimeout(resolve, 300));

describe('publicFetch over HTTP/2 with no body', () => {
  it.each([304, 204])(
    'a %i comes back as a bodiless Response, and releasing the connection crashes nothing',
    async status => {
      const response = await publicFetch()(`${origin}/feed?status=${status}`, { headers: { 'if-none-match': '"v1"' } });
      expect(response.status).toBe(status);
      expect(await response.text()).toBe('');
      await settle();
      expect(uncaught).toEqual([]);
    },
  );

  it('a 200 still returns its body over the same kind of connection', async () => {
    const response = await publicFetch()(`${origin}/feed?status=200`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('feed');
    await settle();
    expect(uncaught).toEqual([]);
  });
});
