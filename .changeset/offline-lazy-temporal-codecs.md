---
'@arki/offline': patch
---

The IndexedDB persister and the mutation queues load the Temporal codecs (and with them `temporal-polyfill`, about 56 KB) on their first read or write, not when the module loads. Before, every page that mounted `PersistedQueryClientProvider` carried the polyfill in its entry script, even when nothing stored held a Temporal value. The stored format is unchanged, so existing caches and queues restore as before. A queue read or write whose codecs cannot load (the chunk did not arrive) returns `offline.queue_storage_unavailable`. `serializeServerQueries` and `hydrateServerQueries` stay synchronous and load the codecs with their own module.

no docs impact: the public API and the stored format are unchanged; the persister's JSDoc says when the codecs load.
no demo impact: no demo measures the entry script.
