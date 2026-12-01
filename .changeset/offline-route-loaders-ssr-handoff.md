---
"@arki/offline": minor
---

Route loaders and server renders work with the persisted query cache. New in `@arki/offline/query`:
`loadQuery(client, options, freshness)` loads one query for a route loader and never waits on a
missing network (TanStack's `ensureQueryData` waits forever offline): offline it returns at once,
`'cache-first'` answers with a stored copy and refreshes a stale one behind it, `'network-first'`
waits for the server online and falls back to the copy. `serializeServerQueries(client)` and
`hydrateServerQueries(client, text)` hand a server render's settled queries to the browser as text
(the router accepts it without a cast), checked by a schema on arrival; `hydrateServerQueries`
returns the `parse` failure for text that is not a hand-off.

`createOfflineRuntime`: the stored cache is restored when the runtime is created, not when the
provider mounts, and `offline.restored` resolves when it is back, so a loader can read it before
anything renders (an offline cold start opens on stored pages). `Provider` takes `client`, the
request's own QueryClient in a server render. New options `maxAge` and `shouldPersistQuery` (what
the device keeps, separate from any SSR dehydration). `createPersistedQueryClient` caps the default
`gcTime` at 2^31-1 ms: a longer `setTimeout` fires at once and deleted every unobserved query.
`persistNow` now applies the same persist filter as the automatic writes.

Fix: two tabs writing the offline queue at once lost entries, and both could send the same entry.
The queue, its dead-letter store and the replay loop now change the stored list in one IndexedDB
transaction (read, change and write together), and a drain holds a Web Lock shared by every tab of
the origin (`<storageKey>:drain`), so a second tab waits and then finds the sent entries gone. On
runtimes without Web Locks (React Native) only the tab's own drains are serialised, as before. New
span `offline.storage.update`. The mutation tests run in real Chromium on real IndexedDB.
