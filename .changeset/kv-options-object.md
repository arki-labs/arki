---
'@arki/kv': minor
---

`new KV` takes one options object (`{ url, namespace, rateLimitPrefix, allowUnverifiedTls, commandTimeoutMs }`), and `createKV` takes the same options without `url`. `createKV` now returns `KV | null`: `null` without `KV_URL` in development and tests, a `KVInitializationError` in production. `createKVInstance`, `initializeKV`, `createRateLimitKV` and the `@arki/kv/instance` entry are removed, as are the `KV_INIT_E002` and `KV_INIT_E004` codes.

Upgrade: docs/upgrades/0.7.1-to-0.8.0.md
