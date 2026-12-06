import type { BrowserCommandContext } from 'vitest/node';
import { defineBrowserCommand } from '@vitest/browser-playwright';

/** Where the fixture dev server (see `global-setup.ts`) serves the fixture pages. */
const FIXTURE_DIR = '/src/pwa/__fixtures__';

/** How long a page gets to start (or not start) a reload after an event. */
const SETTLE_MS = 750;

/**
 * Each scenario runs in a fresh browser context: its own tab, its own `sessionStorage`, and its own
 * network switch, so going offline never cuts the Vitest page off from the test server.
 */
async function openFixturePage({ context, project }: BrowserCommandContext, fixture: string) {
  const browser = context.browser();
  if (browser === null) throw new Error('The browser context has no browser to open a second page in.');
  const scenarioContext = await browser.newContext();
  const scenarioPage = await scenarioContext.newPage();
  const url = new URL(`${FIXTURE_DIR}/${fixture}`, project.getProvidedContext().fixtureServerOrigin);
  return { scenarioContext, scenarioPage, url: url.href };
}

/**
 * Dispatches `vite:preloadError` on a real page that called `registerStaleChunkReload()` and returns how
 * many times the page loaded (a first load counts as 1; each real reload adds 1), and for each event
 * whether the page marked it handled. Vite dispatches the event as cancelable and throws the load error
 * into the app (where error reporting records it) unless a listener calls `preventDefault()`.
 */
export const staleChunkLoads = defineBrowserCommand<[options: { online: boolean; dispatches: number }]>(
  async (commandContext, options) => {
    const { scenarioContext, scenarioPage, url } = await openFixturePage(commandContext, 'stale-chunk.html');
    try {
      let loads = 0;
      scenarioPage.on('load', () => {
        loads += 1;
      });
      await scenarioPage.goto(url);
      await scenarioContext.setOffline(!options.online);
      const handled: boolean[] = [];
      for (let dispatch = 0; dispatch < options.dispatches; dispatch += 1) {
        // `dispatchEvent` returns false when a listener called `preventDefault()`.
        const notCancelled = await scenarioPage.evaluate(() =>
          window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })),
        );
        handled.push(!notCancelled);
        await scenarioPage.waitForTimeout(SETTLE_MS);
        await scenarioPage.waitForLoadState('load');
      }
      return { loads, handled };
    } finally {
      await scenarioContext.close();
    }
  },
);

/**
 * Opens a real page that calls `registerPwa()` while the `virtual:pwa-register` module is blocked at
 * the network. Returns what the page did: errors it raised, unhandled rejections and console warnings.
 */
export const registerPwaWithBlockedModule = defineBrowserCommand<[]>(async commandContext => {
  const { scenarioContext, scenarioPage, url } = await openFixturePage(commandContext, 'register-pwa.html');
  try {
    await scenarioPage.route('**/*virtual:pwa-register*', route => route.abort());
    const pageErrors: string[] = [];
    const warnings: string[] = [];
    scenarioPage.on('pageerror', error => pageErrors.push(error.message));
    scenarioPage.on('console', message => {
      if (message.type() === 'warning') warnings.push(message.text());
    });
    await scenarioPage.goto(url);
    await scenarioPage.waitForTimeout(SETTLE_MS);
    const rejections: unknown = JSON.parse(
      await scenarioPage.evaluate(() => document.documentElement.dataset.rejections ?? '[]'),
    );
    return { pageErrors, warnings, rejections };
  } finally {
    await scenarioContext.close();
  }
});

/** The commands the chromium project registers, under the names tests call them by. */
export const pwaCommands = { staleChunkLoads, registerPwaWithBlockedModule };

type WithoutContext<Command> = Command extends (context: never, ...payload: infer Payload) => infer Result
  ? (...payload: Payload) => Result
  : never;

declare module 'vitest/browser' {
  // Module augmentation can only extend an interface.
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface BrowserCommands {
    staleChunkLoads: WithoutContext<typeof staleChunkLoads>;
    registerPwaWithBlockedModule: WithoutContext<typeof registerPwaWithBlockedModule>;
  }
}
