# Guide: @arki/offline

The long form of the README: cached reads, queued writes, the idempotency contract, SQLite, collections, status hooks, the dev panel, troubleshooting and React Native.

**Your server handler must be safe to run twice.** A queued write can replay more than once. Read [The strict idempotency contract](#the-strict-idempotency-contract) and [How to write an idempotent handler](#how-to-write-an-idempotent-handler) before you queue writes.

The service worker example imports `@arki/tanstack-start/pwa/sw`. Install `@arki/tanstack-start` to use it.

## Keep reads across reloads (`tier: 'cache-only'`)

The TanStack Query cache is persisted to IndexedDB. Reads survive page reloads, PWA cold-launches, and short network outages. No backend changes required.

```ts
// src/lib/offline.ts
import { createIdbPersister } from '@arki/offline/query';

export const idbPersister = createIdbPersister({ storageKey: 'myapp-query' });
```

```tsx skip="fragment: uses the app own router, database, queue or service worker"
// src/lib/orpc/client.tsx
import { PersistedQueryClientProvider } from '@arki/offline/query';
import { idbPersister } from '~/lib/offline';

export function ORPCReactProvider({ children }) {
  return (
    <PersistedQueryClientProvider client={queryClient} persister={idbPersister}>
      {children}
    </PersistedQueryClientProvider>
  );
}
```

```ts skip="fragment: uses the app own router, database, queue or service worker"
// src/service-worker.ts
import '@arki/tanstack-start/pwa/sw';
import { registerOfflineRoutes } from '@arki/offline/pwa';

registerOfflineRoutes({
  appShell: { strategy: 'staleWhileRevalidate', cacheName: 'myapp-shell' },
  apiRoutes: [{ urlPattern: /\/api\//, strategy: 'networkFirst', cacheName: 'myapp-api' }],
});
```

Files the reader saves on purpose (offline listening) go through `downloadedMedia`. The app fetches each file and puts the whole response in `cacheName` under the file's URL. The worker then answers audio and video requests for those URLs from that cache, including `Range` requests, and uses the network for any file that is not saved. It is the app's job to delete saved files; the worker never expires them.

```ts skip="fragment: uses the app own service worker"
registerOfflineRoutes({
  downloadedMedia: { cacheName: 'myapp-audio-downloads' },
});
```

Once the stored cache is restored, `PersistedQueryClientProvider` (and `offline.Provider` from `createOfflineRuntime` in the browser) also:

- refetches what the restore brought back. Restored data keeps the time it was fetched, so within its `staleTime` it would count as fresh and a reload right after a change would show the old data. The stored copy still shows at once, and offline, until the server answers.
- writes the cache at once when a mutation settles, with the provider's `buster` and `dehydrateOptions`. The persister's own writes wait up to a second.

Keep one user's saved answers away from the next user on the same browser with `useForgetOtherUsersQueries(userId)` under the provider or `offline.Provider`. Pass the signed-in user's id, `null` once signed out, or `undefined` while nobody knows yet. The cache records its owner in localStorage under `<storageKey>-owner`. A sign-out or another account drops the last user's answers from memory and IndexedDB, once the restore is done. A cache filled while signed out holds only public answers, so it stays.

```tsx skip="fragment: uses the app own session"
import { useForgetOtherUsersQueries } from '@arki/offline/query';

function QueryCacheOwner({ userId }: { userId: string | null | undefined }) {
  useForgetOtherUsersQueries(userId);
  return null;
}
```

### Route loaders and server renders

`loadQuery(client, options, freshness)` from `@arki/offline/query` loads one query in a route loader and never waits on a missing network (TanStack's `ensureQueryData` waits forever offline). Offline it returns at once. `'cache-first'` (the default) answers with a stored copy and refreshes a stale one behind it. `'network-first'` waits for the server when online and falls back to the stored copy.

`serializeServerQueries(client)` turns a server render's settled queries into text for the router to ship with the HTML. `hydrateServerQueries(client, text)` puts them into the browser's client before the first render. The newer copy wins, so a copy restored from IndexedDB never replaces the server's. Text that is not a hand-off returns the `parse` failure.

```ts skip="fragment: uses the app own router and query options"
import { hydrateServerQueries, loadQuery, serializeServerQueries } from '@arki/offline/query';

// a route loader
loader: ({ context }) => loadQuery(context.queryClient, issueQueryOptions(issueId), 'network-first'),

// the router
dehydrate: () => ({ queries: serializeServerQueries(requestQueryClient) }),
hydrate: ({ queries }) => queries && hydrateServerQueries(offline.queryClient, queries),
```

## Queue writes while offline (`tier: 'queue'`)

On top of cached reads, mutations made while offline are serialized to IndexedDB and replayed in FIFO order when connectivity returns. Each mutation carries an idempotency key; the server deduplicates replays.

```ts skip="fragment: uses the app own router, database, queue or service worker"
import { queueRpcClient } from '@arki/offline/orpc';
import { createOfflineRuntime } from '@arki/offline/preset';

// src/lib/offline.ts
export const offline = createOfflineRuntime({
  tier: 'queue',
  appId: 'myapp',
  rpc: queueRpcClient(link), // your RPCLink<QueueCallContext>, see below
  actorId: () => signedInUserId, // who is signed in now; `null` signed out; `undefined` not known yet
  devtools: true,    // OfflineDevPanel in development
});
```

`queueRpcClient(link)` sends each replayed write through your oRPC link. It puts `idempotencyKey` and `offlineActor` in the call's context (`QueueCallContext`); your link's `headers` callback writes them as the `Idempotency-Key` and `Offline-Actor` headers. When the request never reaches a server (fetch rejects with a `TypeError`), it answers `QueueTransportUnavailable`, which the queue retries with the same key. Any other error keeps its HTTP status for the queue to read. Another transport can implement the structural `AnyRpcClient` interface (`call(path, input, headers)`) itself.

### Account switch: a queued write replays only under the account that made it

The replay request carries the session signed in *at replay*, not the one that queued the write. So each queued entry stores `actorId()` from the moment it was queued. Right before every send attempt (each entry, and each retry after a backoff) the queue reads `actorId()` again and compares, so an account switch in the middle of a replay cannot carry the rest of the queue into the new session:

| Signed in at replay | What happens to the entry |
| --- | --- |
| The same actor | Sent. |
| Nobody (`null`) | Not sent. It stays queued, the pass stops, and the queue emits `'auth-required'`. Call `queue.drain()` after sign-in to resume. |
| A different actor | Not sent. It moves to the dead-letter list with `lastError.code === 'ACTOR_MISMATCH'` and fires `'dead-letter'` / `onDeadLetter`. |

`deadLetter.retry(id)` keeps the original `actorId`, so a retry sends the write only once its own actor is signed in again. Nothing ever rebinds a write to the current account. An entry queued while signed out (`actorId: null`) is sent only while nobody is signed in.

`actorId` must answer synchronously from local state (it runs offline). Feed it from your session store, and call `queue.drain()` when the user signs in.

**The server checks too.** The browser's check cannot see a session cookie that changes after it, right before the request leaves. So every replay also sends `Offline-Actor` (the user who queued it) next to `Idempotency-Key`. The `idempotency()` middleware from `@arki/offline/orpc` refuses a replay with 403 when `Offline-Actor` differs from the session user, when it is missing while someone is signed in, or when it is present with no session. The queue dead-letters a 403. Calls without `Idempotency-Key` are not replays and pass unchecked. If your RPC adapter maps headers into per-call context, forward `Offline-Actor` too.

**Unknown session (offline reload).** After a reload without network the app often cannot tell who is signed in yet. Then `actorId()` answers `undefined`, which is different from `null` (the session says signed out). The queue remembers every id `actorId()` returns on the device (key `<storageKey>:last-actor`). A write queued while `actorId()` is `undefined` is bound to that last actor; if no actor was ever seen on the device it stays `null`. The replay rules above do not change, so such a write is sent only once that last user is signed in again, and is dead-lettered as `ACTOR_MISMATCH` for anyone else.

**Sign-out forgets the last actor.** When `actorId()` answers `null`, the remembered id is deleted. On a shared device this matters: after Ada signs out, a write queued by whoever uses the device next is bound to nobody, never to Ada, so it can never replay under her account. Feed `undefined` only while your session is still loading (for better-auth: `isPending`), never as a stand-in for signed out.

```tsx skip="fragment: uses the app own router, database, queue or service worker"
// src/root-provider.tsx — components read the client with useQueryClient()
<offline.Provider>{children}</offline.Provider>
```

**Server rendering.** In the browser, `offline.Provider` uses one persisted QueryClient for the app's lifetime (`offline.queryClient`). On the server the module that holds `offline` serves every request, so one client there would be one cache for every user. So on the server `offline.Provider` makes a fresh, unpersisted QueryClient for each request, and `offline.queryClient` and `offline.persistNow()` throw. Read the client with `useQueryClient()` inside the provider. `useForgetOtherUsersQueries` does nothing in a server render. In the browser, `offline.Provider` does what `PersistedQueryClientProvider` does after the restore: it refetches data fetched before this page load, writes the cache at once when a mutation settles (with the runtime's `buster` and `shouldPersistQuery`), and serves `useForgetOtherUsersQueries`. In the browser, `offline.persistNow()` resolves `offline.query_cache_persist_failed` when IndexedDB refuses the write (storage full, private mode), and `offline.dispose()` stops the queue's replay loop and removes its window listeners (tests, hot reload).

### The strict idempotency contract

Every procedure queued with `tier: 'queue'` **must** be safe to execute twice with the same result. Declare it **once, on the contract**, with `offlineSafe(p)`:

```ts skip="fragment: uses the app own router, database, queue or service worker"
// features/posts/entrypoints/rpc.ts — the browser-safe contract
import { oc } from '@orpc/contract';
import { offlineSafe } from '@arki/offline/orpc';

export const postsRpcContract = {
  create: offlineSafe(oc.input(createPostInput).output(post)),   // meta: { offlineSafe: true }, in value AND type
  list: oc.input(pageInput(postOrder)).output(page(post)),
};
```

`offlineSafe(p)` is the only way to get `offlineSafe: true` into the meta *type*: `.meta({ offlineSafe: true })` keeps the type the builder declared, so the compiler could never see it.

Install the `idempotency(repo)` middleware **once**, where the app builds its implementer:

```ts skip="fragment: uses the app own router, database, queue or service worker"
// core/orpc.ts (server)
import { IdempotencyRepository, idempotency } from '@arki/offline/server';

export const implementer = implement(rpcContract)
  .$context<RequestContext>()
  .use(idempotency(new IdempotencyRepository(db, idempotencyKeys)));
```

It acts only on procedures whose contract meta says `offlineSafe: true`; every other procedure passes straight through. For a marked one:

1. Reads `Idempotency-Key` from the request header (the replay loop sends it). No key or no signed-in user → runs the handler as usual.
2. Looks up `(idempotency_key, procedure_path, user_id)` in `offline_idempotency_keys`.
3. Found within the 7-day TTL → returns the stored response **without re-running the handler**.
4. Not found → runs the handler and stores its output on success.
5. A handler exception stores nothing. A cache-write failure is reported while the completed handler response is preserved; it never authorizes repeating that operation.

`IdempotencyRepository.store()` returns exact canonical failures. Direct table inserts now require an explicit `idempotencyKeyId.create()` result, narrowed with `isFailure` before SQL. Stored IDs keep their `idk_` prefix and 21-character URL-safe body. Cache writes emit an `offline.idempotency.store` OTel span under the active application context. See [typed cache-write migration](upgrades/idempotency-writes.md).

On the client, pass the procedure's utils leaf — built from the contract with `createOrpcUtils` (`@arki/tanstack-start/orpc/client`), so it carries the procedure's identity:

```tsx skip="fragment: uses the app own router, database, queue or service worker"
// lib/orpc/client.tsx
export const orpc = createOrpcUtils(rpcContract, rpcClient);

// Inside a component
import { useOfflineMutation } from '@arki/offline/mutations';
import { isFailure } from '@arki/failure';

const { mutate, isQueued, isPending, failure } = useOfflineMutation(orpc.posts.create);   // input typed from the contract
const outcome = await mutate({ title: 'Hello' });
if (isFailure(outcome)) return outcome;
// outcome: { idempotencyKey, status: 'queued' | 'sent' | 'dead-letter' }
// Replay sends the same key as the Idempotency-Key header.
```

**TypeScript enforcement:** `useOfflineMutation(orpc.posts.create)` and `queue.enqueue(orpc.posts.create, input)` only compile when the contract marked the procedure with `offlineSafe(p)`. An unmarked procedure, an optional `offlineSafe?: true`, `offlineSafe: false`, or a raw `createTanstackQueryUtils` leaf (no identity) is a compile-time error. `enqueue` checks the mark at run time too, for plain JavaScript callers.

**Several tabs:** every tab of the origin shares one stored queue. Each change to it (enqueue, send, retry, dead-letter) happens in one IndexedDB transaction, so tabs never lose each other's entries, and a drain holds the Web Lock `<storageKey>:drain`, so two tabs never send the same entry at once. Without Web Locks (React Native) only one tab exists anyway.

**Not promised:**

- **That the handler is idempotent.** The mark is a declaration. A replay that misses the cache (a different key, an expired row) runs the handler again, side effects included. Making the handler safe to repeat is the author's job.
- **That two concurrent replays run once.** The middleware is best-effort: lookup, run and store are separate steps, so two replays of one key arriving together can both run the handler.

Add the idempotency table to each app's Drizzle schema:

```ts
// src/db/schema/idempotency.ts
import { idempotencyKeys } from '@arki/offline/server';
export { idempotencyKeys };
```

Run `turbo db:migrations:generate --filter=@myapp/backend` after adding the table.

### SQLite

The table is written once. `idempotencyKeys` is the Postgres table in the default schema. For another Postgres schema or for SQLite, build it from a column kit; the SQLite repository is its own class, because Drizzle's Postgres and SQLite query builders are different classes.

```ts skip="fragment: uses the app own router, database, queue or service worker"
// Postgres, in a schema
import { createIdempotencyTable } from '@arki/offline/server';
import { pgColumns } from '@arki/db/pg';

export const idempotencyKeys = createIdempotencyTable(pgColumns(appSchema));
```

```ts skip="fragment: uses the app own router, database, queue or service worker"
// SQLite (libSQL)
import { SqliteIdempotencyRepository, createIdempotencyTable, idempotency } from '@arki/offline/server';
import { sqliteColumns } from '@arki/db/sqlite';

export const idempotencyKeys = createIdempotencyTable(sqliteColumns());
// db is a libSQL Drizzle database, for example from `createLibsqlDb` in `@arki/db/libsql`.
const repo = new SqliteIdempotencyRepository(db, idempotencyKeys);
```

SQLite limits that apply here:

- Timestamps keep milliseconds, not microseconds. This does not matter for a 7-day window.
- `varchar` limits become `CHECK (length(col) <= n)` constraints. An over-long key is refused and `store()` returns `IdempotencyStoreUnconfirmed`, as on Postgres.
- Tables are not `STRICT`: raw SQL can store a wrongly typed value. Drizzle-typed writes are unaffected.

## Collections

```ts
import { createLocalCollection, createMemoryCollection } from '@arki/offline/collections';
import { z } from 'zod';

const itemSchema = z.object({ id: z.string(), name: z.string() });

// localStorage-backed, cross-tab sync on by default
const items = createLocalCollection({
  storageKey: 'myapp:items',   // prefix with app name to prevent subdomain collisions
  schema: itemSchema,
  getKey: (item) => item.id,
});

// In-memory, resets on page reload — useful for ephemeral reactive UI state
const draft = createMemoryCollection({
  schema: itemSchema,
  getKey: (item) => item.id,
  initialData: [{ id: 'tmp', name: 'Draft item' }],
});
```

Schema validation is mandatory — items that don't conform throw `"Insert validation failed"` at the storage layer, catching corruption early.

`createLocalCollection` accepts any `StandardSchemaV1`-compatible schema (Zod v3+, Valibot, ArkType).

## Status primitives

```tsx skip="fragment: uses the app own router, database, queue or service worker"
import { useOnlineStatus, useQueueDepth, OfflineBanner } from '@arki/offline/status';

// Online status with last-change timestamp
const { online, lastChange } = useOnlineStatus();

// Number of queued offline mutations (shortcut for useQueueStatus().queued)
const depth = useQueueDepth();

// Headless render-prop — you own the visual, the lib owns the data
<OfflineBanner>
  {({ online, queued, deadLettered }) =>
    !online
      ? <Toast>You are offline — {queued} pending changes</Toast>
      : null
  }
</OfflineBanner>
```

`OfflineBanner` works with or without `OfflineQueueProvider` in the tree. When no queue is present, `queued` and `deadLettered` default to 0.

## Dev panel

```tsx skip="fragment: uses the app own router, database, queue or service worker"
import { OfflineDevPanel } from '@arki/offline/devtools';

// Mount alongside your root provider:
<offline.Provider>
  {children}
  <OfflineDevPanel />   {/* hidden in production — import.meta.env.DEV gate */}
</offline.Provider>
```

Or use `devtools: true` in `createOfflineRuntime` to wire it automatically.

The panel shows: online/offline status, queue depth, sending indicator, dead-letter list with retry/discard controls.

## Troubleshooting

### Service worker not updating after a deploy

The `cacheName` strings in `registerOfflineRoutes` control cache versioning. Include a build ID in cache names to force a fresh cache on deploy:

```ts skip="fragment: uses the app own router, database, queue or service worker"
registerOfflineRoutes({
  apiRoutes: [{ cacheName: `myapp-api-${import.meta.env.VITE_BUILD_ID ?? 'dev'}` }],
});
```

### Query cache persisting stale data

Pass a `buster` to `createIdbPersister` or `createPersistedQueryClient`. The buster invalidates the entire IDB cache when it changes — useful for schema-breaking API changes:

```ts skip="fragment: uses the app own router, database, queue or service worker"
createIdbPersister({ storageKey: 'myapp-query', buster: import.meta.env.VITE_BUILD_ID });
```

### Queue stuck — mutations not replaying

Check the dead-letter list: `queue.deadLetter.list()`. Dead-lettered mutations are moved here when the `retry` schedule ends (default: exponential from 1 s to 30 s, at most 5 retries; pass any `@arki/resilience` `Backoff` as `retry`). Common causes:

- **4xx errors** (`REJECTED`): the server refused the write. `lastError.message` holds the server's reason (an oRPC error's `message`), so show it to the person, who fixes the cause and retries, or discards the write.
- **401 errors**: the queue halts and emits `'auth-required'` — user must re-authenticate.
- **`ACTOR_MISMATCH`**: the write was queued under another account. Retry it after that account signs back in, or discard it.
- **5xx errors**: exponential backoff (max 30s) applies — the queue will keep retrying.

Use `OfflineDevPanel` in development to inspect dead-letter entries in real time.

### Dead-letter recovery in production

```ts skip="fragment: uses the app own router, database, queue or service worker"
const entries = await queue.deadLetter.list();
// Retry a specific entry after fixing the underlying issue:
await queue.deadLetter.retry(entries[0].id);
// Or discard it:
await queue.deadLetter.discard(entries[0].id);
```

### Idempotency key collision

Each queued mutation gets a securely generated 21-character URL-safe ID with the existing Nano ID representation. `queuedMutationId` and `mutationIdempotencyKey` give its queue identity and transport token separate nominal types; validated persistence restores both without changing stored strings. Cache records have a separate nominal `idempotencyKeyId`, with the same random-body format and an `idk_` prefix. Cache lookup is scoped by `(userId, procedurePath, idempotencyKey)`; tokens from different users or procedures address different records.

### How to write an idempotent handler

A handler is idempotent when running it twice produces the same observable state. Common patterns:

```ts skip="fragment: uses the app own router, database, queue or service worker"
// ✅ Upsert — safe to replay
.handler(async ({ input, context }) => {
  await db.insert(posts).values({ id: input.id, ...input })
    .onConflictDoUpdate({ target: posts.id, set: input });
})

// ✅ Conditional insert — skip if already exists
.handler(async ({ input, context }) => {
  const existing = await db.query.posts.findFirst({ where: eq(posts.id, input.id) });
  if (existing) return existing;  // idempotency: same result as first call
  return db.insert(posts).values(input).returning().then(r => r[0]);
})

// ❌ Append-only without dedup — replay creates duplicates
.handler(async ({ input }) => {
  await db.insert(events).values(input); // WRONG — no dedup
})
```

## Queue outcomes

`queue.enqueue()` and `useOfflineMutation().mutate()` return `EnqueueReceipt | EnqueueFailure`. Check `isFailure` before reading receipt fields. The hook exposes `isPending` and the original `failure` for rendering. `ENQUEUE_FAILURES` is the canonical failure list. Entropy refusals retain their original identity and occur before persistence or RPC.

`QueueStorageUnavailable` means existing local state could not be read. Corrupt or incompatible stored queue/dead-letter bytes are preserved and rejected; they no longer look like an empty queue. `QueueAcceptanceUnconfirmed` carries the original queue ID and idempotency token: a local write or remote effect may already have succeeded. Reconcile using that identity before retrying. A dead-letter receipt is never reported as sent.

The enqueue boundary emits `offline.queue.enqueue` under the active OTel context, without requiring an SDK. Only canonical failure codes are exported; IDs, inputs, actors and causes stay out of spans. Reporting faults cannot suppress or repeat execution. After an accepted RPC, a local removal failure does not repeat the RPC on another drain of the same runtime. Across reloads, the server idempotency middleware remains required.

`queue.drain()` and `ReplayLoop.drainNow()` return `void | DrainFailure`. `queue.deadLetter.retry()` preserves that same result; list/discard and the storage primitives return `QueueStorageFailure` alongside their normal values. Check every returned result with `isFailure`. `DRAIN_FAILURES` and `QUEUE_STORAGE_FAILURES` are the canonical definition tuples.

`QueueStorageCorrupt` preserves invalid stored bytes. `QueuePersistenceUnconfirmed` requires reading local state before repeating a local write. `QueueEffectUnconfirmed` carries the identity of a remotely accepted effect whose cleanup needs reconciliation. Unknown adapter defects stop replay as `UnexpectedDefect`; mark a known network outage with `QueueTransportUnavailable()` so the queue can own its retries. HTTP status refusals retain auth/4xx/5xx policy. An explicit drain resumes an authentication halt.

Background failures reach queue events and `queue.status().failure`; hooks and devtools preserve/display them. Storage, actor persistence, dead-letter operations and drain have default spans under the active context. 

## React Native

On React Native, use TanStack's own offline stack for the query cache and the write queue. `@arki/offline` gives you `./collections` there, and `./orpc` on your server.

| Need | Use on React Native | Version (npm, 2026-11-05) |
| --- | --- | --- |
| Persisted query cache | `createAsyncStoragePersister` from `@tanstack/query-async-storage-persister`, over `@react-native-async-storage/async-storage` or the default export of `expo-sqlite/kv-store` | 5.106.1; AsyncStorage 3.1.1; expo-sqlite 58.0.15 (Expo SDK 58) |
| Online state for queries | TanStack Query `onlineManager.setEventListener`, wired to `expo-network` (`addNetworkStateListener`, plus `getNetworkStateAsync` at start) | expo-network 58.0.4 |
| Refetch on focus | `focusManager.setFocused(state === 'active')` on `AppState` `change` events (`react-native`) | the app's React Native |
| Queued writes | `@tanstack/offline-transactions/react-native`: the outbox with a NetInfo + `AppState` online detector; you give it a storage adapter (the TanStack guide shows one over AsyncStorage) | 1.2.0; needs `@tanstack/db` `^1.0.0-rc.0` and `@react-native-community/netinfo` `>=11` (12.0.1) |
| Random source for TanStack DB | `react-native-get-random-values`, imported once at the top of `index.js` | 2.1.0 |

`@arki/offline/query`, `./mutations`, `./preset`, `./status` and `./devtools` are web-only (they need IndexedDB, browser events or the DOM). An accidental import of `./status` or `./mutations` in a React Native app does not crash. `./status` loads and reports online, since React Native's `navigator` has no `onLine`. The queue loads too, but every enqueue returns the typed failure `offline.queue_storage_unavailable` (there is no IndexedDB), and nothing is sent.

What `@arki/offline` provides on React Native:

- `@arki/offline/collections`: `createMemoryCollection` works once `react-native-get-random-values` is imported. Without a random source TanStack DB refuses to build the collection ("No secure random number generator available"). `createLocalCollection` keeps its rows in the global `localStorage` when one exists, for example after `import 'expo-sqlite/localStorage/install'`, and otherwise in memory only, as on a server. It never listens for cross-tab `storage` events on React Native. The Hermes smoke proves this with a stand-in `localStorage`, not with `expo-sqlite` itself.
- `@arki/offline/server`: `idempotency()` stores the first answer for each `Idempotency-Key`. Send the key TanStack's offline transaction gives your mutation as that header, so a replayed write runs once.

```ts skip="fragment: needs a React Native app with expo-network and AsyncStorage installed"
// index.js — first line, before anything that builds a TanStack DB collection.
import 'react-native-get-random-values';

// App setup.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { focusManager, onlineManager } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { AppState } from 'react-native';

export const persister = createAsyncStoragePersister({ storage: AsyncStorage });

onlineManager.setEventListener(setOnline => {
  void Network.getNetworkStateAsync().then(state => setOnline(state.isConnected === true));
  const subscription = Network.addNetworkStateListener(state => setOnline(state.isConnected === true));
  return () => subscription.remove();
});

AppState.addEventListener('change', state => focusManager.setFocused(state === 'active'));
```

