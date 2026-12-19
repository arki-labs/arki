---
'@arki/offline': minor
---

`PersistedQueryClientProvider` fixes three saved-cache faults. After the restore, data fetched before this page load is marked stale and refetches (restored data kept its old fetch time, so it counted as fresh). When a mutation settles, the cache is written at once with the provider's `buster` and `dehydrateOptions` (the persister's own writes wait up to a second). New `useForgetOtherUsersQueries(userId)`: a sign-out or another account drops the last user's answers from memory and IndexedDB, once the restore is done.

Breaking: the provider's `persister` is now an `IdbPersister`, which gains a `storageKey` field. See `docs/upgrades/0.3-to-0.4.md`.

no demo impact: the offline demos do not render the provider.
