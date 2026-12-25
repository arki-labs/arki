---
'@arki/kv': minor
---

`KV` has three Redis stream methods: `streamAdd(key, value, { maxLength })` appends a JSON value and trims the stream to about `maxLength` entries; `streamAfter(key, afterId, schema, { limit })` reads the entries after an id; `streamLatest(key, schema, { limit })` reads the newest entries. Values are checked against the Standard Schema you pass. An entry that does not match is left out and its id is listed in `skipped`, so one bad entry cannot block a catch-up. Each method returns `KvUnavailable` or `KvCancelled` as a value, like the other commands. New types: `StreamAddOptions`, `StreamReadOptions`.
