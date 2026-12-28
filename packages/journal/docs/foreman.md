# Foreman

Foreman is the console where an operator looks at an app's jobs and workflow runs and steers them (retry, cancel, approve). The `@arki/admin` package is the contract between an app and Foreman. This page shows the journal's modules for it.


`@arki/journal/foreman` is the job console for Foreman. `@arki/admin` is an optional peer. `journalJobsModule` serves the job reads and verbs above, with previews and approvals.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import { journalJobsModule } from '@arki/journal/foreman';

const jobsModule = journalJobsModule({ journal, db, payload: 'hidden', jobs: queueRunner });
// foreman({ ..., modules: [jobsModule] })
```

Options: `journal` and `db` (the root database) are required. `payload` is `'hidden'` (default) or `'redacted'`: what `journal.job` and `journal.archivedJob` show of a job's input. A list never carries a payload. `jobs` is the worker's runner; with it `journal.strandedJobs` also counts queue rows no handler knows. Error text goes through `redactSecrets`. Archive and purge rules come from `journal.retention`.

| Id                                                                                                                                                                          | Kind   | Permission       | Risk   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------- | ------ |
| `journal.jobs`, `journal.job`, `journal.jobCounts`, `journal.strandedJobs`, `journal.jobOperations`, `journal.archivedJobs`, `journal.archivedJob`, `journal.archiveStatus` | read   | `journal:read`   | read   |
| `journal.retryJob`                                                                                                                                                          | action | `journal:retry`  | low    |
| `journal.retryDead`                                                                                                                                                         | action | `journal:retry`  | medium |
| `journal.discardJob`                                                                                                                                                        | action | `journal:delete` | medium |
| `journal.purgeDead`                                                                                                                                                         | action | `journal:delete` | medium |
| `journal.cancelJob`                                                                                                                                                         | action | `journal:delete` | high   |
| `journal.replayJob`                                                                                                                                                         | action | `journal:retry`  | high   |

Every action previews first. Execute re-checks the revision the approval pinned, runs the journal verb, and records the approver and the execution id in the operations audit. `retryDead` is all or nothing on the previewed set. `journal.replayJob` says in its preview that the new job has a new id.

The refusals are `ModuleError`s (see `@arki/admin`), so Foreman answers each with its own status. The codes are in `JOURNAL_JOBS_ERROR_CODES`:

| Code                | Name            | Status | Meaning                                                               |
| ------------------- | --------------- | ------ | --------------------------------------------------------------------- |
| `ARKI_JOURNAL_E001` | `staleRevision` | 409    | The job or set changed since the preview.                             |
| `ARKI_JOURNAL_E002` | `notDead`       | 409    | The action needs a dead job and it is not dead, or is gone.           |
| `ARKI_JOURNAL_E003` | `boundTooShort` | 400    | `purgeDead` `olderThanDays` is shorter than `retention.retryableFor`. |
| `ARKI_JOURNAL_E004` | `notPending`    | 409    | `cancelJob` needs a ready or delayed job.                             |
| `ARKI_JOURNAL_E005` | `exists`        | 409    | `replayJob` is blocked by a job with the same dedupe key.             |

`journalReceiptStore` and `foremanReceiptTables` live here too. They used to be `@arki/admin/pg`. Import them from `@arki/journal/foreman`.
