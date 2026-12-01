import { onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';

import { loadQuery } from '../../src/query/loadQuery.ts';

/**
 * WHY: a route loader that awaits a query decides whether a page opens at all. Offline it must open
 * on what the device kept (TanStack's `ensureQueryData` waits forever there); online, today's edition
 * must never be yesterday's copy, while a story may show its copy at once and refresh behind it.
 */
const TODAY = ['digest', 'today'];

function serverAnswering(edition: string) {
  const calls: string[] = [];
  return {
    calls,
    options: {
      queryKey: TODAY,
      queryFn: () => {
        calls.push(edition);
        return Promise.resolve(edition);
      },
      staleTime: 1000,
    },
  };
}

function clientHolding(edition: string, savedMsAgo: number) {
  const client = new QueryClient();
  client.setQueryData(TODAY, edition, { updatedAt: Date.now() - savedMsAgo });
  return client;
}

afterEach(() => onlineManager.setOnline(true));

describe('loadQuery', () => {
  it('opens offline at once on the stored copy instead of waiting for the network', async () => {
    onlineManager.setOnline(false);
    const client = clientHolding('Monday edition', 60_000);
    const server = serverAnswering('Tuesday edition');

    await loadQuery(client, server.options, 'network-first');

    expect(client.getQueryData(TODAY)).toBe('Monday edition');
    expect(server.calls).toEqual([]);
  });

  it('opens offline with nothing stored, leaving the page to say it was not downloaded', async () => {
    onlineManager.setOnline(false);
    const client = new QueryClient();

    await loadQuery(client, serverAnswering('Tuesday edition').options);

    expect(client.getQueryData(TODAY)).toBeUndefined();
  });

  it('network-first waits for the server when online, so a stale copy never shows as today', async () => {
    const client = clientHolding('Monday edition', 60_000);
    const server = serverAnswering('Tuesday edition');

    await loadQuery(client, server.options, 'network-first');

    expect(client.getQueryData(TODAY)).toBe('Tuesday edition');
  });

  it('cache-first answers with the copy at once and refreshes a stale one behind it', async () => {
    const client = clientHolding('Monday edition', 60_000);
    const answers: ((edition: string) => void)[] = [];
    const slowServer = new Promise<string>(resolve => answers.push(resolve));

    await loadQuery(client, { queryKey: TODAY, queryFn: () => slowServer, staleTime: 1000 }, 'cache-first');

    // The loader is done while the server has not answered yet: the page opens on the copy.
    expect(client.getQueryData(TODAY)).toBe('Monday edition');
    for (const answer of answers) answer('Tuesday edition');
    await expect.poll(() => client.getQueryData(TODAY)).toBe('Tuesday edition');
  });

  it('makes no request while the copy is fresh', async () => {
    const client = clientHolding('Monday edition', 0);
    const server = serverAnswering('Tuesday edition');

    await loadQuery(client, server.options, 'network-first');

    expect(server.calls).toEqual([]);
  });

  it('keeps the stored copy when the server fails, instead of failing the page', async () => {
    const client = clientHolding('Monday edition', 60_000);

    await loadQuery(client, { queryKey: TODAY, queryFn: () => Promise.reject(new Error('502')) }, 'network-first');

    expect(client.getQueryData(TODAY)).toBe('Monday edition');
    expect(client.getQueryState(TODAY)?.status).toBe('error');
  });
});
