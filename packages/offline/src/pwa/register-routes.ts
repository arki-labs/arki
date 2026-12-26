/// <reference lib="webworker" />
import { registerRoute, NavigationRoute, Route } from 'workbox-routing';
import { createPartialResponse } from 'workbox-range-requests';
import { createStrategy } from './strategies.js';
import type { FetchStrategy } from './strategies.js';

export type AppShellConfig = {
  strategy?: 'networkFirst' | 'staleWhileRevalidate';
  maxAgeSeconds?: number;
  cacheName?: string;
}

export type ApiRouteConfig = {
  urlPattern: RegExp;
  strategy: 'networkFirst' | 'staleWhileRevalidate';
  maxAgeSeconds?: number;
  cacheName?: string;
}

export type StaticAssetConfig = {
  urlPattern: RegExp;
  strategy?: Extract<FetchStrategy, 'cacheFirst' | 'staleWhileRevalidate'>;
  cacheName?: string;
}

/**
 * Media the app saved on purpose (a download for offline listening). The app puts the full
 * response in this cache under the file's URL; the service worker then answers any audio or
 * video request for that URL from the cache, including `Range` requests, and goes to the
 * network for every file that is not saved.
 */
export type DownloadedMediaConfig = {
  cacheName: string;
}

export type RegisterOfflineRoutesOptions = {
  appShell?: AppShellConfig;
  downloadedMedia?: DownloadedMediaConfig;
  apiRoutes?: ApiRouteConfig[];
  staticAssets?: StaticAssetConfig[];
}

/**
 * Registers Workbox fetch strategies for app shell, API routes, and static assets.
 *
 * Call this in your service worker file after `import '@arki/tanstack-start/pwa/sw'`.
 *
 * Invariant: `networkFirst` is the safe default for API routes — it always
 * tries the network, so queued mutations are never "answered" by a stale cache.
 *
 * Cache busting is handled at the strategy level via `cacheName`. Include a
 * build ID suffix in `cacheName` to invalidate on deploy (e.g. `api-v${buildId}`).
 *
 * @example
 * ```ts
 * // src/service-worker.ts
 * import '@arki/tanstack-start/pwa/sw';
 * import { registerOfflineRoutes } from '@arki/offline/pwa';
 *
 * registerOfflineRoutes({
 *   appShell: { strategy: 'staleWhileRevalidate', cacheName: 'app-shell' },
 *   apiRoutes: [
 *     { urlPattern: /\/rpc\//, strategy: 'networkFirst', maxAgeSeconds: 60, cacheName: 'api' },
 *   ],
 * });
 * ```
 */
export function registerOfflineRoutes(options: RegisterOfflineRoutesOptions = {}): void {
  const { appShell, apiRoutes = [], staticAssets = [], downloadedMedia } = options;

  // Downloaded media first: a saved file wins over any other route that would match its URL.
  if (downloadedMedia) {
    const { cacheName } = downloadedMedia;
    registerRoute(
      new Route(
        ({ request }) => request.destination === 'audio' || request.destination === 'video',
        async ({ request }) => {
          const cache = await caches.open(cacheName);
          const saved = await cache.match(request.url);
          if (saved === undefined) return fetch(request);
          // Media elements ask for byte ranges; a whole saved file answers them.
          return createPartialResponse(request, saved);
        },
      ),
    );
  }

  // App shell — navigation requests (HTML document fetches)
  if (appShell) {
    const handler = createStrategy(appShell.strategy ?? 'staleWhileRevalidate', {
      cacheName: appShell.cacheName ?? 'arki-app-shell',
      maxAgeSeconds: appShell.maxAgeSeconds,
    });
    registerRoute(new NavigationRoute(handler));
  }

  // API routes
  for (const route of apiRoutes) {
    const handler = createStrategy(route.strategy, {
      cacheName: route.cacheName ?? 'arki-api',
      maxAgeSeconds: route.maxAgeSeconds,
    });
    registerRoute(new Route(({ url }) => route.urlPattern.test(url.href), handler));
  }

  // Static assets
  for (const asset of staticAssets) {
    const handler = createStrategy(asset.strategy ?? 'cacheFirst', {
      cacheName: asset.cacheName ?? 'arki-static',
    });
    registerRoute(new Route(({ url }) => asset.urlPattern.test(url.href), handler));
  }
}
