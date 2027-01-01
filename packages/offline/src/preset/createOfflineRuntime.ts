import type { DefaultOptions, Query } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { IsRestoringProvider, isServer, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { persistQueryClient } from '@tanstack/query-persist-client-core';
import { createElement, Fragment, useEffect, useState } from 'react';

import type { AnyRpcClient, OfflineMutationQueue } from '../mutations/queue.js';
import { OfflineDevPanel } from '../devtools/DevPanel.js';
import { OFFLINE_ERROR_CODES, OfflineError } from '../errors.js';
import { OfflineQueueProvider } from '../mutations/OfflineQueueProvider.js';
import { createOfflineMutationQueue } from '../mutations/queue.js';
import type { QueryCachePersistFailed } from '../query/failures.js';
import type { PersistedQueryClient } from '../query/createPersistedQueryClient.js';
import { createPersistedQueryClient } from '../query/createPersistedQueryClient.js';
import { PersistedCacheScope } from '../query/PersistedCacheScope.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type CacheOnlyConfig = {
  tier: 'cache-only';
  appId: string;
  buster?: string;
  /**
   * How long a stored cache stays usable, in ms, counted from its last write. The whole cache is one
   * entry rewritten on every change, so a reader who uses the app never reaches it; it only clears a
   * device that was away longer. Default 24 hours.
   */
  maxAge?: number;
  /**
   * Which queries the device keeps in IndexedDB. Server renders never read it (their dehydration is
   * the app router's). Default: the client's `queryDefaults.dehydrate` filter, else successful queries.
   */
  shouldPersistQuery?: (query: Query) => boolean;
  devtools?: boolean;
  /** Forwarded to the underlying QueryClient — wire SuperJSON / staleTime / dehydration filters here. */
  queryDefaults?: DefaultOptions;
};

export type QueueConfig = {
  tier: 'queue';
  appId: string;
  rpc: AnyRpcClient;
  /** Who is signed in now (`null`: signed out; `undefined`: not known yet). Queued writes replay only under the actor that queued them. */
  actorId: () => string | null | undefined;
  buster?: string;
  /**
   * How long a stored cache stays usable, in ms, counted from its last write. The whole cache is one
   * entry rewritten on every change, so a reader who uses the app never reaches it; it only clears a
   * device that was away longer. Default 24 hours.
   */
  maxAge?: number;
  /**
   * Which queries the device keeps in IndexedDB. Server renders never read it (their dehydration is
   * the app router's). Default: the client's `queryDefaults.dehydrate` filter, else successful queries.
   */
  shouldPersistQuery?: (query: Query) => boolean;
  devtools?: boolean;
  /** Forwarded to the underlying QueryClient — wire SuperJSON / staleTime / dehydration filters here. */
  queryDefaults?: DefaultOptions;
};

export type OfflineRuntimeConfig = CacheOnlyConfig | QueueConfig;

export type OfflineRuntime = {
  /**
   * The browser's one persisted QueryClient. Browser only: reading it on the server throws, because a
   * module-level client there would be one cache shared by every request. On the server each render of
   * `Provider` gets its own client; read it with `useQueryClient()`.
   */
  queryClient: QueryClient;
  /**
   * Writes the persisted query cache to IndexedDB now and resolves when it is stored. After removing
   * a query that must not come back (a deleted item), await it before the page can reload: the
   * automatic writes are throttled to one a second. Resolves `offline.query_cache_persist_failed` when
   * IndexedDB refuses the write. Browser only: on the server it rejects.
   */
  persistNow: () => Promise<void | ReturnType<typeof QueryCachePersistFailed>>;
  /**
   * Resolves once the stored cache is back in `queryClient` (or found empty, expired or unreadable).
   * The restore starts when the runtime is created, not when a component mounts, so a route loader
   * can await it and read the cache before anything renders: an offline cold start opens on the
   * reader's stored pages instead of an empty cache. Already resolved on the server.
   */
  restored: Promise<void>;
  queue?: OfflineMutationQueue;
  /** Stops the queue's replay loop and removes its window listeners. Call it when the runtime is torn down (tests, hot reload). */
  dispose: () => void;
  /**
   * In the browser: the persisted client. On the server: `client` when given (the request's client
   * that the route loaders filled, so the render sees their data), else a fresh one for this render.
   * Never persisted on the server.
   */
  Provider: (props: { client?: QueryClient; children: ReactNode }) => ReactNode;
};

function browserOnly(member: string): OfflineError {
  return new OfflineError(
    OFFLINE_ERROR_CODES.browserOnly,
    `@arki/offline: offline.${member} exists only in the browser. On the server every request gets its own ` +
      'QueryClient inside <offline.Provider>; read it with useQueryClient().',
    'On the server read the request client with useQueryClient() inside <offline.Provider>.',
  );
}

/**
 * One QueryClient per server render, so no request reads another request's cache. `gcTime: Infinity`
 * is TanStack Query's server default: no garbage-collection timers, so the cache is freed with the
 * request. The persisted cache's 24-hour `gcTime` is for the browser and would keep each request's
 * data in memory for a day.
 */
function RequestQueryClientProvider(props: { defaultOptions?: DefaultOptions; children: ReactNode }): ReactNode {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          ...props.defaultOptions,
          queries: { ...props.defaultOptions?.queries, gcTime: Number.POSITIVE_INFINITY },
        },
      }),
  );
  return createElement(QueryClientProvider, { client: queryClient, children: props.children });
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Creates a fully-wired offline runtime in a single call.
 *
 * Tier 'cache-only' (Tier 1): persisted QueryClient only.
 * Reads survive page reloads and short network outages.
 * Use this as the default for most apps.
 *
 * Tier 'queue' (Tier 2): persisted QueryClient + OfflineMutationQueue.
 * Writes made while offline are queued and replayed on reconnect.
 * Only use this in apps where write durability during offline sessions matters.
 *
 * @example — template usage (Tier 1):
 * ```ts
 * // src/lib/offline.ts
 * import { createOfflineRuntime } from '@arki/offline/preset';
 * import { rpcClient } from './orpc/client';
 *
 * export const offline = createOfflineRuntime({
 *   tier: 'cache-only',
 *   appId: 'myapp',
 *   devtools: true,
 * });
 * ```
 *
 * @example — Tier 2 with mutation queue:
 * ```ts
 * export const offline = createOfflineRuntime({
 *   tier: 'queue',
 *   appId: 'shop',
 *   rpc: rpcClient,
 *   actorId: () => signedInUserId, // your session state; `null` signed out, `undefined` not known yet
 *   devtools: true,
 * });
 * ```
 *
 * Then wire the Provider in your root provider. Components read the client with `useQueryClient()`:
 * ```tsx
 * <offline.Provider>{children}</offline.Provider>
 * ```
 *
 * In the browser, `Provider` uses one persisted QueryClient (`offline.queryClient`). On the server
 * (SSR) this module serves every request, so `Provider` makes a fresh, unpersisted client for each
 * request instead, and `offline.queryClient` throws there.
 */
export function createOfflineRuntime(config: OfflineRuntimeConfig): OfflineRuntime {
  const { appId, devtools = false, queryDefaults } = config;

  // Browser only: on the server one module-level client would be a cache shared by every request.
  const persisted = isServer
    ? undefined
    : createPersistedQueryClient({
        storageKey: `arki-offline-query:${appId}`,
        buster: config.buster,
        maxAge: config.maxAge,
        shouldPersistQuery: config.shouldPersistQuery,
        defaultOptions: queryDefaults,
      });

  // TanStack Query starts out online and learns otherwise only from an `offline` event, which a page
  // loaded while offline never fires: queries and loaders would then call a server they cannot reach.
  // Start from the browser's own flag. (React Native has none: `navigator.onLine` is undefined there.)
  if (!isServer && typeof navigator !== 'undefined' && navigator.onLine === false) onlineManager.setOnline(false);

  // Restore now, then save on every change (throttled by the persister). `persistQueryClient` catches a
  // failed or expired restore itself (it drops the stored entry), so `restored` never rejects.
  let restoreDone = persisted === undefined;
  const restored: Promise<void> = persisted
    ? persistQueryClient({
        queryClient: persisted.queryClient,
        persister: persisted.persister,
        maxAge: persisted.maxAge,
        buster: persisted.buster,
        dehydrateOptions: persisted.dehydrateOptions,
      })[1].then(() => {
        restoreDone = true;
      })
    : Promise.resolve();

  /**
   * The browser provider. While the restore runs, `IsRestoringProvider` holds back the first fetches of
   * mounted queries, as TanStack's `PersistQueryClientProvider` does, so a query does not fetch what
   * the restore is about to put back. Inside it, `PersistedCacheScope` does what `PersistedQueryClientProvider`
   * does after a restore: it marks data from before this page load stale, saves the cache when a mutation
   * settles, and serves `useForgetOtherUsersQueries`.
   */
  function BrowserQueryClientProvider(props: { persisted: PersistedQueryClient; children: ReactNode }): ReactNode {
    const { queryClient, persister, buster, dehydrateOptions } = props.persisted;
    const [isRestoring, setIsRestoring] = useState(!restoreDone);
    useEffect(() => {
      let active = true;
      if (isRestoring) void restored.then(() => active && setIsRestoring(false));
      return () => {
        active = false;
      };
    }, [isRestoring]);
    return createElement(QueryClientProvider, {
      client: queryClient,
      children: createElement(IsRestoringProvider, {
        value: isRestoring,
        children: createElement(PersistedCacheScope, { persister, buster, dehydrateOptions, children: props.children }),
      }),
    });
  }

  let queue: OfflineMutationQueue | undefined;

  if (config.tier === 'queue') {
    queue = createOfflineMutationQueue({
      storageKey: `arki-offline-mutations:${appId}`,
      deadLetterStorageKey: `arki-offline-mutations-dead:${appId}`,
      rpc: config.rpc,
      actorId: config.actorId,
    });
  }

  function Provider({ client, children }: { client?: QueryClient; children: ReactNode }): ReactNode {
    let content: ReactNode = children;

    // Dev panel floats visually, but must stay inside the queue provider when
    // tier 'queue' is enabled so it can inspect queued/dead-lettered writes.
    if (devtools) {
      content = createElement(Fragment, null, content, createElement(OfflineDevPanel));
    }

    // Innermost: queue provider (only in tier 'queue')
    if (queue) {
      content = createElement(OfflineQueueProvider, { queue, children: content });
    }

    // Outer: the query client provider. On the server, the request's client, or a fresh one.
    if (!persisted) {
      if (client) return createElement(QueryClientProvider, { client, children: content });
      return createElement(RequestQueryClientProvider, { defaultOptions: queryDefaults, children: content });
    }

    return createElement(BrowserQueryClientProvider, { persisted, children: content });
  }

  return {
    get queryClient() {
      if (!persisted) throw browserOnly('queryClient');
      return persisted.queryClient;
    },
    persistNow: () => (persisted ? persisted.persistNow() : Promise.reject(browserOnly('persistNow()'))),
    restored,
    queue,
    dispose: () => queue?.dispose(),
    Provider,
  };
}
