import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';
import { instant } from '@arki/date';

import { hydrateServerQueries, serializeServerQueries } from '../../src/query/server-queries.ts';

/**
 * WHY: a server render loads a page's queries; the browser must start from exactly that data (dates
 * included) with no second request, and a copy the device stored earlier must never replace it.
 */
const TODAY = [['digest', 'getLatest'], { type: 'query' }];

function serverRenderLoaded(edition: { title: string; sentAt: ReturnType<typeof instant> }) {
  const server = new QueryClient();
  server.setQueryData(TODAY, edition);
  return server;
}

describe('server queries hand-off', () => {
  it('gives the browser the server data with its dates intact and still fresh', () => {
    const sentAt = instant('2026-12-01T06:00:00Z');
    const text = serializeServerQueries(serverRenderLoaded({ title: 'Tuesday edition', sentAt }));
    const browser = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });

    expect(text).not.toBeNull();
    const outcome = hydrateServerQueries(browser, text ?? '');

    expect(isFailure(outcome)).toBe(false);
    const data = browser.getQueryData<{ title: string; sentAt: ReturnType<typeof instant> }>(TODAY);
    expect(data?.title).toBe('Tuesday edition');
    expect(data?.sentAt.equals(sentAt)).toBe(true);
    expect(browser.getQueryCache().find({ queryKey: TODAY })?.isStale()).toBe(false);
  });

  it('keeps the server copy over an older one the device restored first', () => {
    const text = serializeServerQueries(
      serverRenderLoaded({ title: 'Tuesday edition', sentAt: instant('2026-12-01T06:00:00Z') }),
    );
    const browser = new QueryClient();
    browser.setQueryData(TODAY, { title: 'Monday edition' }, { updatedAt: Date.now() - 86_400_000 });

    const outcome = hydrateServerQueries(browser, text ?? '');

    expect(isFailure(outcome)).toBe(false);
    expect(browser.getQueryData<{ title: string }>(TODAY)?.title).toBe('Tuesday edition');
  });

  it('ships nothing for a render that loaded no queries', () => {
    expect(serializeServerQueries(new QueryClient())).toBeNull();
  });

  it('refuses text that is not a query hand-off instead of filling the cache with it', () => {
    const browser = new QueryClient();

    const outcome = hydrateServerQueries(browser, '{"json":{"queries":"not a list"}}');

    expect(isFailure(outcome)).toBe(true);
    expect(browser.getQueryCache().getAll()).toEqual([]);
  });
});
