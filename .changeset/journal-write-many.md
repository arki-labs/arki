---
'@arki/journal': patch
---

`journal.writeMany(tx, entity, { meta, items })` writes many entities of one kind in one savepoint, with statements per call instead of per entity: one append lock, one locking read of every row in key order, one log-top read, one seq stamp, one event append, one insert of the new rows, one jobs insert and one wake. Each item is `write`'s `id`, `events` and `expectedVersion`; the result is each item's `WriteResult` in input order. All or nothing: any item's refusal rolls the whole call back and comes back as `write` gives it, a `JournalError` naming that item's id. More than `BATCH_LIMIT` (1000) items or one id twice is `InvalidInput` before any SQL. `write`, `adopt` and a command's `write` now run on the same core with one item, so their checks and their statements are unchanged. Inline projections and `with-event` starts in `writeMany` run after every row of the call is saved. The event log interfaces gain two optional members, `appendMany` and `highestVersions`; the built-in log has both, and a log without them is called once per entity. `eventLogContract` checks them when a log has them. `AppendBatch` names `append`'s argument.

no docs impact: README, agent guide and llms.txt updated in this change. no demo impact: no demo does bulk writes.
