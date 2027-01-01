---
'@arki/journal': patch
---

Every error the journal throws now has a stable code. A misuse at run time (two operations at once on one transaction, `drain` or `worker` given a transaction, a hook that calls `next` twice or never, a bad `expectedVersion`, an `events` function that returns no array, a `runAt` or wake time that is not a valid Date, a step key function that returns `''`, a `kurrentEvents` prefix with `-`, a `workflowHarness` call that finds nothing to run) throws `JournalError` with `BAD_ARGUMENT`; an effect job whose effect no longer handles its event throws `BAD_DEFINITION`; `forget` that finds no event at a version throws `HISTORY_GAP`; a step whose worker stopped or lost its lease throws `LEASE_LOST`; and internal checks (a saved row missing columns, a job row without its name, a stamp count that does not match) throw `FailureError` with `ARKI_FAILURE_E008` from `invariant`. The message text after the code is unchanged, so a match on `journal:` inside the message still works, but the message now starts with the code, not with `journal:`, and the `runAt` and wake-time errors are no longer a `TypeError`. Match on `code` instead.

no demo impact: the same conditions throw as before; only the error class and code change.
