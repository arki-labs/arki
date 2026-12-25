import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { PublicFetchTransport } from '../public-fetch.js';
import { NetworkFailure, UnsafeUrl } from '../failures.js';
import { FETCH_ALLOW_HOSTS_ENV, safeFetchBytes, systemTransport } from '../public-fetch.js';

// Real servers on this machine. The resolver is the one outside service stood in: it names the
// addresses of `feeds.test`, and FETCH_ALLOW_HOSTS lets that host through at a loopback address.
const previous = process.env[FETCH_ALLOW_HOSTS_ENV];
const closers: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  if (previous === undefined) delete process.env[FETCH_ALLOW_HOSTS_ENV];
  else process.env[FETCH_ALLOW_HOSTS_ENV] = previous;
  await Promise.all(closers.splice(0).map(close => close()));
});

/** A server that listens on IPv4 loopback only, so its port is closed at `::1` and `127.0.0.2`. */
async function listen(answer: 'text' | 'hang up') {
  const methods: string[] = [];
  const server = createServer((request, response) => {
    methods.push(request.method ?? '');
    if (answer === 'text') response.end('feed');
    else request.socket.destroy();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => new Promise(resolve => server.close(resolve)));
  const { port } = server.address() as AddressInfo;
  process.env[FETCH_ALLOW_HOSTS_ENV] = `feeds.test:${port}`;
  return { url: `http://feeds.test:${port}/feed.xml`, methods };
}

const resolvesTo = (...addresses: string[]): PublicFetchTransport => ({
  ...systemTransport,
  lookup: async () => addresses.map(address => ({ address, family: address.includes(':') ? 6 : 4 })),
});

describe('a host with an address this machine cannot reach', () => {
  // WHY: a dual-stack host often lists IPv6 first; on a machine without IPv6 every such feed used to fail.
  it('tries the next checked address when the first refuses the connection', async () => {
    const { url, methods } = await listen('text');
    const result = await safeFetchBytes(url, { transport: resolvesTo('::1', '127.0.0.1') });
    expect(isFailure(result)).toBe(false);
    expect(result).toMatchObject({ status: 200 });
    expect(methods).toEqual(['GET']);
  });

  it('reaches the other family on its second try, however many addresses the first family lists', async () => {
    const { url } = await listen('text');
    const unreachable = ['::1', '::1', '::1', '::1', '::1', '::1'];
    expect(await safeFetchBytes(url, { transport: resolvesTo(...unreachable, '127.0.0.1') })).toMatchObject({ status: 200 });
  });

  it('is a NetworkFailure when no address opens a connection', async () => {
    const { url, methods } = await listen('text');
    expect(NetworkFailure.is(await safeFetchBytes(url, { transport: resolvesTo('::1') }))).toBe(true);
    expect(methods).toEqual([]);
  });

  // WHY: once a server has the request it may have acted on it; sending a POST again could do it twice.
  it('never repeats a request that reached a server', async () => {
    const { url, methods } = await listen('hang up');
    const result = await safeFetchBytes(url, { method: 'POST', body: 'x', transport: resolvesTo('127.0.0.1', '127.0.0.1') });
    expect(NetworkFailure.is(result)).toBe(true);
    expect(methods).toEqual(['POST']);
  });

  it('still refuses the host when any of its addresses is private, before the first connection', async () => {
    const { url, methods } = await listen('text');
    process.env[FETCH_ALLOW_HOSTS_ENV] = '';
    expect(UnsafeUrl.is(await safeFetchBytes(url, { transport: resolvesTo('8.8.8.8', '127.0.0.1') }))).toBe(true);
    expect(methods).toEqual([]);
  });
});
