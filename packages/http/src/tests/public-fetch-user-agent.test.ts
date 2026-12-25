import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { orThrow } from '@arki/failure';

import { FETCH_ALLOW_HOSTS_ENV, safeFetchBytes } from '../public-fetch.js';

// Real servers on this machine; the allow list is the only stand-in, and it is the package's own test switch.
type Listening = { server: Server; origin: string; seen: IncomingHttpHeaders[] };

async function listen(outcome: { status: number; location?: string }): Promise<Listening> {
  const seen: IncomingHttpHeaders[] = [];
  const server = createServer((request, response) => {
    seen.push(request.headers);
    if (outcome.location === undefined) response.writeHead(outcome.status).end('audio');
    else response.writeHead(outcome.status, { location: outcome.location }).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Test server has no port.');
  return { server, origin: `http://127.0.0.1:${address.port}`, seen };
}

let servers: Server[] = [];
const previous = process.env[FETCH_ALLOW_HOSTS_ENV];

beforeEach(() => {
  servers = [];
});
afterEach(async () => {
  if (previous === undefined) delete process.env[FETCH_ALLOW_HOSTS_ENV];
  else process.env[FETCH_ALLOW_HOSTS_ENV] = previous;
  await Promise.all(servers.map(server => new Promise<void>(resolve => server.close(() => resolve()))));
});

describe('userAgent option', () => {
  // WHY: publishers' hosts leave a self-identified bot out of download counts, and audio links nearly always redirect to a CDN.
  it('reaches the last host after a redirect to another origin, while a private header does not', async () => {
    const target = await listen({ status: 200 });
    const first = await listen({ status: 302, location: `${target.origin}/episode.mp3` });
    servers.push(target.server, first.server);
    process.env[FETCH_ALLOW_HOSTS_ENV] = [first.origin, target.origin].map(origin => new URL(origin).host).join(',');

    const result = orThrow(
      await safeFetchBytes(`${first.origin}/start`, { userAgent: 'TestBot/1.0', headers: { 'x-private': 'secret', authorization: 'Bearer secret' } }),
    );

    expect(new TextDecoder().decode(result.bytes)).toBe('audio');
    expect(first.seen[0]).toMatchObject({ 'user-agent': 'TestBot/1.0', 'x-private': 'secret' });
    expect(target.seen[0]?.['user-agent']).toBe('TestBot/1.0');
    expect(target.seen[0]?.['x-private']).toBeUndefined();
    expect(target.seen[0]?.authorization).toBeUndefined();
  });

  it('sends no custom agent when none is given', async () => {
    const only = await listen({ status: 200 });
    servers.push(only.server);
    process.env[FETCH_ALLOW_HOSTS_ENV] = new URL(only.origin).host;
    orThrow(await safeFetchBytes(only.origin));
    expect(only.seen[0]?.['user-agent']).not.toBe('TestBot/1.0');
  });
});
