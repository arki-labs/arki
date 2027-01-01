---
'@arki/journal': minor
---

The types now hold two rules the runtime already enforced. A recorded event is read-only all the way down: `Recorded` and `RecordedOf` type `data` as the new `Frozen<…>` (arrays `readonly T[]`, objects `readonly` at every level) and `meta` as read-only at its top level, so `e.data.items.sort()` no longer compiles; reducers may return such frozen data as it is. An entity's type carries its `events` setting (`eventStorage` is `'stored'`, `'transient'` or the log's type), `initJournal({ events })` keeps the journal default in a new fourth type parameter of `JournalDefinitions`, and `replay`, `verify`, `repair`, `forget`, `adopt` and `copyLog` on a transient entity do not compile (the new `KeepsHistory`). Breaking: code that changed event data, or named the mutable event shape in a type, updates as `docs/upgrades/0.6.2-to-0.7.0.md` shows.
