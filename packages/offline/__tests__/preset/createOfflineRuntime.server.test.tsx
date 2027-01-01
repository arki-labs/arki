import { useQuery } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// No IndexedDB on the server. The stand-in only keeps the import from touching a real one.
vi.mock('idb-keyval', () => ({
  get: vi.fn(() => Promise.resolve()),
  set: vi.fn(() => Promise.resolve()),
  del: vi.fn(() => Promise.resolve()),
}));

const { createOfflineRuntime } = await import('../../src/preset/createOfflineRuntime.ts');
const { useForgetOtherUsersQueries } = await import('../../src/query/useForgetOtherUsersQueries.ts');
const { OFFLINE_ERROR_CODES } = await import('../../src/errors.ts');

const SCHEDULE_KEY = ['digest', 'preferences'];

/** What the owner's request puts in the cache while the server renders their page. */
function OwnerPage() {
  const { data = 'nothing cached' } = useQuery({ queryKey: SCHEDULE_KEY, queryFn: () => 'unused', initialData: 'owner: Mondays 07:00' });
  return <p>{data}</p>;
}

/** A stranger's request renders the same page, and must start from an empty cache. */
function StrangerPage() {
  const { data = 'nothing cached' } = useQuery({ queryKey: SCHEDULE_KEY, queryFn: () => 'unused', enabled: false });
  return <p>{data}</p>;
}

describe('createOfflineRuntime on the server', () => {
  // The runtime is created once at module load, and on the server that module serves every request.
  // One shared cache would put the owner's data in a stranger's server-rendered page.
  it('gives each server render its own cache, so one request never sees another request data', () => {
    const offline = createOfflineRuntime({ tier: 'cache-only', appId: 'leak-test' });

    const ownerHtml = renderToString(<offline.Provider><OwnerPage /></offline.Provider>);
    const strangerHtml = renderToString(<offline.Provider><StrangerPage /></offline.Provider>);

    expect(ownerHtml).toContain('owner: Mondays 07:00');
    expect(strangerHtml).toContain('nothing cached');
    expect(strangerHtml).not.toContain('owner');
  });

  // A module-level client on the server is exactly the shared cache above, so reaching it must fail loudly.
  it('refuses to hand out the browser query client on the server', () => {
    const offline = createOfflineRuntime({ tier: 'cache-only', appId: 'leak-test' });

    expect(() => offline.queryClient).toThrow(/only in the browser/);
    expect(() => offline.queryClient).toThrow(expect.objectContaining({ code: OFFLINE_ERROR_CODES.browserOnly }));
  });
});

describe('useForgetOtherUsersQueries on the server', () => {
  // The same component tree renders on the server and in the browser. The server Provider has no stored
  // cache to forget, so the hook must render there instead of failing the whole page.
  it('renders under the runtime Provider without a persisted cache', () => {
    const offline = createOfflineRuntime({ tier: 'cache-only', appId: 'owner-test' });
    function Page() {
      useForgetOtherUsersQueries('usr_a');
      return <p>page</p>;
    }

    expect(renderToString(<offline.Provider><Page /></offline.Provider>)).toContain('page');
  });
});

describe('createOfflineRuntime dispose', () => {
  // The queue listens to the global object's online and offline events (in a browser, `window`). A
  // runtime that is torn down (a test, a hot reload) must take those listeners with it, or every old
  // queue keeps replaying.
  it('removes the queue window listeners', () => {
    const added: string[] = [];
    const removed: string[] = [];
    vi.stubGlobal('addEventListener', (type: string) => added.push(type));
    vi.stubGlobal('removeEventListener', (type: string) => removed.push(type));
    const offline = createOfflineRuntime({
      tier: 'queue',
      appId: 'dispose-test',
      rpc: { call: () => Promise.resolve() },
      actorId: () => null,
    });
    expect(added.toSorted()).toEqual(['offline', 'online']);

    offline.dispose();

    expect(removed.toSorted()).toEqual(['offline', 'online']);
    vi.unstubAllGlobals();
  });
});

