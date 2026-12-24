---
'@arki/offline': minor
---

`createOfflineRuntime`'s browser `Provider` now does what `PersistedQueryClientProvider` does after a restore. Both render the same code. Data fetched before this page load is marked stale and refetches. A settled mutation writes the cache at once with the runtime's `buster` and `shouldPersistQuery`. `useForgetOtherUsersQueries(userId)` works under it (it threw before). In a server render the hook does nothing.

Breaking: under the preset, restored data within its `staleTime` now refetches once the restore is done. See `docs/upgrades/0.3-to-0.4.md`.

no demo impact: no demo in this repo renders the preset Provider.
