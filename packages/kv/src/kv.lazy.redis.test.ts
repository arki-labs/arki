/** `KV` opens no connection until first use, then works against a real Redis (testcontainers; needs Docker). */
import type { StartedRedisContainer } from '@testcontainers/redis';
import { RedisContainer } from '@testcontainers/redis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { z } from '@arki/contracts';

import { KV } from './index.js';

let container: StartedRedisContainer;
let url: string;

beforeAll(async () => {
  container = await new RedisContainer('redis:7-alpine').start();
  url = container.getConnectionUrl();
}, 120_000);

afterAll(async () => {
  await container.stop();
});

/** Active handles by type (`TCPSocketWrap`, `Timeout`, ...), so two snapshots can be compared. */
const handleCounts = () => {
  const counts = new Map<string, number>();
  for (const type of process.getActiveResourcesInfo()) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
};

describe('lazy connection', () => {
  it('opens no socket and no timer when constructed, and works on first use', async () => {
    const before = handleCounts();
    const kv = new KV({ url, namespace: 'lazy-ns' });
    // Give a client that connects at once time to open its socket.
    await new Promise(resolve => setTimeout(resolve, 200));
    const after = handleCounts();
    expect(after.get('TCPSocketWrap') ?? 0).toBe(before.get('TCPSocketWrap') ?? 0);
    expect(after.get('Timeout') ?? 0).toBeLessThanOrEqual(before.get('Timeout') ?? 0);

    expect(await kv.set('lazy-key', { n: 1 }, 60)).toBe(true);
    expect(await kv.get('lazy-key', z.object({ n: z.number() }))).toEqual({ n: 1 });
    expect(await kv.setIfNotExists('lazy-nx', 'a', 60)).toBe(true);
    expect(await kv.publish('lazy-channel', 'hello')).toBe(0);

    expect(await kv.close()).toBeUndefined();
  });

  it('rate limiting starts on memory, then moves to Redis once the first-use connection is ready', async () => {
    const kv = new KV({ url, namespace: 'lazy-limiter-ns' });
    // The first call starts the connection; until it is ready the limiter counts in this process only.
    kv.getRateLimiter('login', { points: 2, duration: 60 });
    expect(kv.degradedRateLimiters).toEqual(['login']);

    const deadline = Date.now() + 5000;
    while (kv.degradedRateLimiters.length > 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
      kv.getRateLimiter('login', { points: 2, duration: 60 });
    }
    expect(kv.degradedRateLimiters).toEqual([]);
    const limiter = kv.getRateLimiter('login', { points: 2, duration: 60 });
    const first = await limiter.consume('user');
    expect(first.remainingPoints).toBe(1);

    expect(await kv.close()).toBeUndefined();
  });

  it('closing a client that never connected succeeds and opens nothing', async () => {
    const before = handleCounts();
    const kv = new KV({ url, namespace: 'lazy-close-ns' });
    expect(await kv.close()).toBeUndefined();
    expect(handleCounts().get('TCPSocketWrap') ?? 0).toBe(before.get('TCPSocketWrap') ?? 0);
  });
});
