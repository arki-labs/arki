# @arki/offline

> Make a web app work with no network: keep reads, and queue writes until you are back online.

Save the data your React app has read, so pages still open offline. Optionally queue writes made offline and replay them when the network returns. Use it with TanStack Query and oRPC in a browser app.

Contents: [Install](#install) · [Quick start](#quick-start) · [Common tasks](#common-tasks) · [Failure behaviour](#failure-behaviour) · [Limits](#limits) · [Public imports](#public-imports) · [Documentation](#documentation)

## Install

```sh
bun add @arki/offline @tanstack/react-query react @orpc/contract @orpc/server
# npm install @arki/offline @tanstack/react-query react @orpc/contract @orpc/server
```

For the database store of the idempotency middleware (`@arki/offline/server`), also install `@arki/db` and `drizzle-orm`. For the service worker helpers (`@arki/offline/pwa`), install `workbox-*` as your build needs.

## Quick start

`createOfflineRuntime` wires everything. With `tier: 'cache-only'` it saves the TanStack Query cache in IndexedDB, so reads survive reloads and short outages. Mount its provider once, at the root of the app.

```tsx
import type { ReactNode } from 'react';

import { createOfflineRuntime } from '@arki/offline/preset';

export const offline = createOfflineRuntime({ tier: 'cache-only', appId: 'pizzeria' });

// Wrap the app in this. Components read the query client with `useQueryClient()` as usual.
export function Providers({ children }: { children: ReactNode }) {
  return <offline.Provider>{children}</offline.Provider>;
}
```

Reload the page while offline: data the app read before is shown at once from IndexedDB, then refreshed when the network is back.

## When not to use this

- You build for React Native and need a persisted query cache or a write queue. Use TanStack's own offline stack there. See [React Native](docs/guide.md#react-native).
- You need true local-first sync with conflict resolution. This package keeps reads and queues writes; it does not merge changes.
- Your writes cannot run twice with the same result. A replayed write can run twice, so a handler must be idempotent.

## Runtime support

Browsers, Node, Bun and Deno for most entries; the service worker helpers run in a browser only; `./collections` also runs on Hermes (React Native). Full table: [docs/runtimes.md](docs/runtimes.md).

## Common tasks

**Your server handler must be safe to run twice** when you queue writes. See [How to write an idempotent handler](docs/guide.md#how-to-write-an-idempotent-handler).

Queue writes made offline. Mark the procedure `offlineSafe` on the contract, add the `idempotency()` middleware on the server, and switch the runtime to `tier: 'queue'`:

```ts skip="fragment: needs your oRPC link, session and server; full set-up in docs/guide.md"
import { queueRpcClient } from '@arki/offline/orpc';
import { createOfflineRuntime } from '@arki/offline/preset';

export const offline = createOfflineRuntime({
  tier: 'queue',
  appId: 'pizzeria',
  rpc: queueRpcClient(link), // your oRPC RPCLink
  actorId: () => signedInUserId, // who is signed in now; `null` signed out; `undefined` not known yet
});
```

Show an offline banner. You own the look; the library gives the data:

```tsx skip="fragment: needs your own Toast component"
import { OfflineBanner } from '@arki/offline/status';

<OfflineBanner>
  {({ online, queued }) => (online ? null : <Toast>You are offline. {queued} changes are waiting.</Toast>)}
</OfflineBanner>;
```

Cache pages for the service worker. Call `registerOfflineRoutes` from `@arki/offline/pwa` in your service worker file. See [docs/guide.md](docs/guide.md#keep-reads-across-reloads-tier-cache-only).

## Which one to use

- Use `@arki/offline/preset` first. It wires the other entries.
- Use `@arki/offline/query` when you want only the persisted query client, without the runtime.
- Use `@arki/offline/mutations` and `@arki/offline/orpc` when you build the write queue yourself.
- Use `@arki/offline/server` on the server for the idempotency middleware.

## Failure behaviour

Operations return failures as values. Check them with `isFailure` from `@arki/failure`. Match on `code`, never on the message.

| Code                                    | When                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `offline.query_cache_persist_failed`    | IndexedDB refused a cache write (storage full, private mode).               |
| `offline.queue_storage_unavailable`     | The existing queue could not be read, or there is no IndexedDB.             |
| `offline.queue_storage_corrupt`         | Stored queue bytes do not match their contract. They are kept, not erased.  |
| `offline.queue_encoding_failure`        | Offline state could not be serialized.                                      |
| `offline.queue_persistence_unconfirmed` | A local write was not confirmed. Read local state before you write again.   |
| `offline.queue_acceptance_unconfirmed`  | The outcome of a queued write could not be confirmed. Reconcile first.      |
| `offline.queue_effect_unconfirmed`      | The server accepted the write, but local cleanup was not confirmed.         |
| `offline.queue_transport_unavailable`   | The transport is down. The queue owns the retry.                            |
| `offline.idempotency_store_unconfirmed` | The database did not confirm the first answer was cached; it may be saved. Never run the completed handler again. |

`queue.enqueue()` returns a receipt or a failure. `queue.drain()` returns nothing or a failure. See [Queue outcomes](docs/guide.md#queue-outcomes).

Using the package wrong throws an `OfflineError` (or an `OfflineTypeError`) with a stable `code`, from `@arki/offline/errors`:

| Code                | When                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------- |
| `ARKI_OFFLINE_E001` | `useOfflineQueue` has no `<OfflineQueueProvider>` above it.                             |
| `ARKI_OFFLINE_E002` | `useForgetOtherUsersQueries` has no persisted provider above it, in the browser.        |
| `ARKI_OFFLINE_E003` | `enqueue` got an operation not marked `offlineSafe`. It is a `TypeError`.               |
| `ARKI_OFFLINE_E004` | The stored query cache has the wrong shape. The persister drops it; no caller sees it. |
| `ARKI_OFFLINE_E005` | `offline.queryClient` or `offline.persistNow()` was read on the server.                 |

## Limits

- A replayed write can run twice. Every queued procedure must be safe to run twice with the same result.
- The retry schedule defaults to exponential from 1 s to 30 s, at most 5 retries. Then the write moves to the dead-letter list.
- A queued write replays only under the account that made it. A different account dead-letters it as `ACTOR_MISMATCH`.
- `./query`, `./mutations`, `./preset`, `./status` and `./devtools` are web-only. On React Native only `./collections` applies; `./server` runs on the server.
- `./pwa` runs in a browser service worker only.
- On the server, `offline.Provider` makes a fresh unpersisted query client for each request.

## Public imports

| Import                      | What it holds                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `@arki/offline/query`       | Persisted query client: `createIdbPersister`, `PersistedQueryClientProvider`, `createPersistedQueryClient`, `useForgetOtherUsersQueries`. |
| `@arki/offline/mutations`   | The write queue, its replay loop, dead-letter store, hooks and the queue failures.                     |
| `@arki/offline/collections` | `createLocalCollection`, `createMemoryCollection`.                                                      |
| `@arki/offline/pwa`         | Workbox helpers for a service worker: `registerOfflineRoutes`, `createStrategy`.                       |
| `@arki/offline/status`      | `useOnlineStatus`, `useQueueDepth`, `OfflineBanner`.                                                   |
| `@arki/offline/orpc`        | `offlineSafe`, `idempotencyKeyId`, `queueRpcClient` and the store failures. Safe in the browser.        |
| `@arki/offline/server`      | The `idempotency()` middleware, the idempotency table and its Postgres and SQLite repositories.        |
| `@arki/offline/devtools`    | `OfflineDevPanel`, for development.                                                                    |
| `@arki/offline/preset`      | `createOfflineRuntime()`, which wires the other entries.                                               |
| `@arki/offline/errors`      | `OFFLINE_ERROR_CODES`, `OfflineError`, `OfflineTypeError`: the codes of the thrown usage mistakes.      |

There is no root entry. [docs/api.md](docs/api.md) lists every export.

## Documentation

- [Guide](docs/guide.md): cached reads, queued writes, the idempotency contract, SQLite, collections, status hooks, troubleshooting and React Native.
- [Runtime support](docs/runtimes.md) and [Observability](docs/observability.md).
- [API reference](docs/api.md): every export, by import path.
- [Agent guide](docs/agent-guide.md): the model, the task map, the rules and the errors.
- [Upgrade notes](docs/upgrades/idempotency-writes.md): the idempotency write change.
- [Upgrade notes, 0.3 to 0.4](docs/upgrades/0.3-to-0.4.md): the persisted query provider.
- [llms.txt](llms.txt): the import map for agents.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the browser or runtime, and the failure `code`.
