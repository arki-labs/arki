import { describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';

// Each case opens a second, real Chromium page that loads `client.ts` through Vitest's own Vite server.
// A reload cannot happen inside the test page itself: it would end the test run.

describe('registerPwa', () => {
  it('logs a warning instead of an unhandled rejection when virtual:pwa-register fails to load', async () => {
    const result = await commands.registerPwaWithBlockedModule();

    expect(result.pageErrors).toEqual([]);
    expect(result.rejections).toEqual([]);
    expect(result.warnings).toEqual([expect.stringContaining('Service worker registration skipped')]);
  });
});

describe('registerStaleChunkReload', () => {
  // After a deploy, the old page asks for chunks that no longer exist: one reload fetches the new build.
  // A second error right after must not reload again, or a chunk that is truly gone would loop forever.
  it('reloads once when a chunk is missing online', async () => {
    const { loads } = await commands.staleChunkLoads({ online: true, dispatches: 2 });

    expect(loads).toBe(2);
  });

  // The reload is the recovery, so the error it recovers from is handled: left unhandled, Vite throws it
  // into the app and error reporting files an issue for every stale tab after a deploy (ekuation,
  // GlitchTip issue 38). The second error is not recovered (no reload), so it must still surface.
  it('marks the error handled only when it reloads', async () => {
    const online = await commands.staleChunkLoads({ online: true, dispatches: 2 });
    const offline = await commands.staleChunkLoads({ online: false, dispatches: 1 });

    expect(online.handled).toEqual([true, false]);
    expect(offline.handled).toEqual([false]);
  });

  // Offline, a chunk fails for lack of network. A reload would replace the working page with the
  // browser's offline error page, which is what readers saw when they lost their connection.
  it('keeps the page when a chunk fails offline', async () => {
    const { loads } = await commands.staleChunkLoads({ online: false, dispatches: 1 });

    expect(loads).toBe(1);
  });
});
