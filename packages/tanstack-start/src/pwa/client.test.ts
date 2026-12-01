import { fakeLog } from '@arki/log/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('virtual:pwa-register', () => {
  throw new Error('chunk blocked');
});

describe('registerPwa', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('logs a warning instead of an unhandled rejection when virtual:pwa-register fails to load', async () => {
    using fake = fakeLog();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    vi.stubGlobal('window', { addEventListener: vi.fn(), location: { reload: vi.fn() } });
    vi.stubGlobal('navigator', { serviceWorker: {} });

    const { registerPwa } = await import('./client.js');
    expect(() => registerPwa()).not.toThrow();
    await new Promise(resolve => setTimeout(resolve, 20));
    process.off('unhandledRejection', onUnhandled);

    expect(unhandled).toEqual([]);
    fake.assertLogged({ level: 'warn' });
  });
});

describe('registerStaleChunkReload', () => {
  // The handler registers once per module: each case loads a fresh copy.
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A window that dispatches real events, and counts reloads. */
  function stubWindow(onLine: boolean) {
    const target = new EventTarget();
    const reload = vi.fn();
    const storage = new Map<string, string>();
    vi.stubGlobal('window', Object.assign(target, { location: { reload } }));
    vi.stubGlobal('navigator', { onLine });
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    return { target, reload };
  }

  // After a deploy, the old page asks for chunks that no longer exist: one reload fetches the new build.
  it('reloads once when a chunk is missing online', async () => {
    const { target, reload } = stubWindow(true);
    const { registerStaleChunkReload } = await import('./client.js');

    registerStaleChunkReload();
    target.dispatchEvent(new Event('vite:preloadError'));

    expect(reload).toHaveBeenCalledOnce();
  });

  // Offline, a chunk fails for lack of network. A reload would replace the working page with the
  // browser's offline error page, which is what readers saw when they lost their connection.
  it('keeps the page when a chunk fails offline', async () => {
    const { target, reload } = stubWindow(false);
    const { registerStaleChunkReload } = await import('./client.js');

    registerStaleChunkReload();
    target.dispatchEvent(new Event('vite:preloadError'));

    expect(reload).not.toHaveBeenCalled();
  });
});
