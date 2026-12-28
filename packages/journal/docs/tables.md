# Tables

The tables the journal creates and what is in them.


`journalTables()` returns the tables: `events`, `receipts`, `cursors`, `jobs`, `jobAttempts`, `jobArchive`, `jobOperations`, `workflowRuns`, `workflowSteps`, `workflowSignals`, `workflowWaits` and `limits`. The app's migrations create them (`drizzle-kit generate`). The library never creates tables at runtime.

`workflowRuns` has three nullable columns for start timing: `start_at` (the planned start of a delayed run), `ttl_at` (when a run that has not started expires) and `ttl_ms` (the `ttl`, so `reschedule` can move `ttl_at`). Its `state` may be `expired`. An app upgrading from an earlier version generates a migration for them.

`workflowRuns` also has `batch_id` (the batch of `def.startBatch` that started the run, indexed by `workflow_runs_batch_id_idx`) and `replay_of` (the run that `journal.workflows.replay` started this one from). Both are nullable `varchar(256)`. An app upgrading generates a migration for them; old runs keep `null`.

`workflowRuns` has three nullable `integer` columns for the run's overrides: `max_attempts`, `step_timeout_ms` and `priority`, from `def.start`. An app upgrading generates a migration for them (`drizzle-kit generate`); old runs keep `null`, so their steps run as their definitions say.

`workflowRuns.state` may be `queued` (`onBusy: 'queue'`), and a partial index on the queued runs, `workflow_runs_queued_idx` on `(started_at, id) where state = 'queued'`, finds the oldest one a freed slot promotes. An app upgrading generates a migration for it (`drizzle-kit generate`).

`workflowRuns` has `transitions` (`integer not null default 0`): how many nodes the run started on a first try, which `limits.transitions` caps. An app upgrading generates a migration for it (`drizzle-kit generate`), and backfills the runs that are still open (see the upgrade note).

`workflowRuns` has `limits` (`text[] not null default '{}'`): the shared limits (`concurrency.shared`) the run holds, with a GIN index on the unfinished runs (`workflow_runs_limits_idx`). A workflow's own limit is not listed: it counts the runs by `name`, so runs started before this column count too. `limits` (`journal_limits`) is the `journal.limit` entity: `name varchar(256) primary key`, `paused boolean not null default false`, `total integer`, `per_key integer`, `keys jsonb not null default '{}'` (per key `{ perKey, until }`) and `version`. A limit nobody changed has no row. An app upgrading generates a migration for both (`drizzle-kit generate`).

**Export every table on its own.** drizzle-kit collects only a schema module's top-level exports, so a table that sits only inside the `journalTables()` object never gets a migration. Export each one, and add `ExportsEveryJournalTable` from `@arki/journal/pg` so a table added in a later version fails the build until you export it:

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import type * as thisModule from './journal.tables'; // the module itself

const tables = journalTables(schema);
export const journalEvents = tables.events;
// …one export per table
export type JournalTablesCheck = ExportsEveryJournalTable<typeof thisModule>;
```

A missing export reads `Property 'missingJournalTableExports' is missing … required in type '{ missingJournalTableExports: "jobArchive"; }'`. Tables match by type, so the export names are yours. Then run `drizzle-kit generate`.

`seq` is commit order, not only insert order. Every write takes one advisory transaction lock (`pg_advisory_xact_lock`, namespace `0x4a524e4c`) at its start and holds it until the transaction commits, so a transaction that took a lower `seq` always commits first. A reader that remembers the last `seq` it saw, as an async projection's cursor does, therefore misses nothing. The cost: event appends across the whole app commit one transaction at a time, and a transaction that writes events and then does slow work holds every other writer until it commits. Keep writes near the end of a transaction, or keep the transaction short.

```text
journal_events
  seq          bigserial primary key      -- commit order, used by rerun
  id           varchar not null unique    -- evt_xxx
  kind         varchar(64) not null
  entity_id    varchar(256) not null
  version      integer not null           -- 1, 2, 3 per entity
  type         varchar(128) not null
  data         jsonb not null
  meta         jsonb not null
  recorded_at  timestamptz not null default now()
  command_id      varchar                 -- cmd_xxx, the run that wrote it; null for a bare write
  cause_seq       bigint                  -- the event whose effect ran that command; else null
  correlation_id  varchar                 -- one per chain; see Tracing
  erased_at       timestamptz             -- set by forget; data holds the erased form
  schema_version  integer not null default 1  -- the event's version when data was written
  unique (kind, entity_id, version)
  index (correlation_id)

journal_receipts
  key           varchar(256) primary key  -- the app's idempotency key
  command       varchar(128) not null
  input         jsonb not null            -- the parsed input, after JSON
  result        jsonb                     -- { value } when finished; {} for no value; null while running
  command_id    varchar not null
  recorded_at   timestamptz not null default now()
  owner         varchar(64)               -- response cache rows only (@arki/journal/http); null on a command receipt
  expires_at    timestamptz               -- completed response replay only; null while unresolved
  response      jsonb                     -- response cache rows only; null while the request runs

journal_cursors
  name          varchar(128) primary key  -- the async projection
  seq           bigint not null default 0 -- global scan progress
  updated_at    timestamptz not null default now()

journal_jobs
  id            varchar primary key       -- job_xxx; pass it on as an idempotency key
  kind          varchar(8) not null default 'effect' -- 'effect' or 'queue'
  event_seq     bigint references journal_events(seq) -- effect rows of a stored event; null for a transient entity's event
  effect        varchar(128)                          -- effect rows only
  job_name      varchar(128)                          -- queue rows only
  args          jsonb                                 -- queue rows: the input (JSON null is allowed); effect rows: the job's copy of its journal_events row
  dedupe_key    varchar(256)                          -- queue rows only; optional
  priority      integer not null default 0 -- from the effect's schedule; higher first
  attempts      integer not null default 0
  available_at  timestamptz not null default now()
  lease_until   timestamptz
  lease_token   varchar
  last_error    text
  dead_at       timestamptz               -- set after 8 failed attempts
  enqueued_at   timestamptz not null default now() -- when the row was written; the archive needs the age
  replay_of     text                      -- the archived job id a replay came from
  unique (event_seq, effect)
  unique ((args->>'id'), effect) where kind = 'effect' -- one job per event and effect, transient events included
  unique (job_name, dedupe_key) where dedupe_key is not null
  check journal_jobs_kind_check             -- an effect row has effect and args (and event_seq when the event is stored) and no job_name or dedupe_key;
                                            -- a queue row has job_name and args and no event_seq or effect
  index (priority desc, available_at) where dead_at is null

journal_job_attempts
  id            varchar primary key       -- att_xxx
  job_id        varchar not null references journal_jobs(id) on delete cascade
  attempt       integer not null          -- 1, 2, 3 for this job's tries
  started_at    timestamptz not null default now()
  finished_at   timestamptz               -- null while the attempt is open
  outcome       varchar(16)               -- 'ok' | 'retry' | 'dead' | 'superseded'; null while open
  error         text
  index (job_id, started_at)

journal_job_archive
  id            varchar primary key       -- the finished job's id (job_xxx)
  kind, event_seq, effect, job_name, args, dedupe_key, priority   -- as in journal_jobs; no foreign key
  enqueued_at   timestamptz not null
  attempts      integer not null
  last_error    text
  outcome       varchar(16) not null      -- 'completed' | 'dead' | 'discarded' | 'cancelled'
  attempt_log   jsonb                     -- the attempt rows, oldest first
  replay_of     text
  finished_at   timestamptz not null
  archived_at   timestamptz not null default now()
  keep_until    timestamptz               -- from the retention policy; null keeps it forever
  exported_at   timestamptz               -- set once the archive sink has the row
  index (keep_until)
  index (archived_at) where exported_at is null
  index (outcome, coalesce(effect, job_name), archived_at)

journal_job_operations
  id            varchar primary key       -- jop_xxx
  action        varchar(32) not null      -- retry, retryDead, discard, cancel, replay, purgeDead, exportArchive, pruneArchive
  actor         varchar(256) not null
  reason        text
  execution_id  varchar(256)              -- the Foreman execution, when there was one
  job_ids       jsonb not null            -- the ids it touched
  count         integer not null
  at            timestamptz not null default now()
  gin index (job_ids)
```

`kind = 'effect'` rows are the rows the journal always had. `unique (event_seq, effect)` stays. NULLs are distinct, so queue rows never collide on it. A transient entity's effect rows have no `event_seq`; `unique ((args->>'id'), effect) where kind = 'effect'` keeps one job per event and effect for them too, archive replay included. The due index serves both kinds. A dedupe key is scoped to its `job_name`.

**Effect rows carry their event.** `args` holds the `journal_events` row the write inserted, as JSON. The worker, `journal.job` and the workflow runner read the event from there and never join `journal_events`, so a job runs the same whether or not its entity keeps event rows. The copy is decoded as replay decodes a row, so upcasters apply to a job queued before a release. `StoredEventRow` from `@arki/journal/pg` parses `args` back to the row type (its timestamps come back as `Date`). The copy is also in `journal_job_archive` for as long as the archive keeps the job (7 days by default): `forget` rewrites both copies in the same transaction as the event row.

**Migrating an existing app.** Run `drizzle-kit generate`. The new migration drops `NOT NULL` on `event_seq` and `effect`, adds the four columns and the check, and creates the dedupe index. Every statement is additive or relaxes a constraint. Existing rows take the default `kind = 'effect'` and pass the check. The check scans the table once. The table is small, because rows are deleted on success. If it holds very many dead rows, edit the generated SQL to add the check as `NOT VALID` and run `VALIDATE CONSTRAINT` after.

**Upgrading to job operations and the archive.** Three tables are new (`journal_job_attempts`, `journal_job_archive`, `journal_job_operations`) and `journal_jobs` gains `enqueued_at` and `replay_of`. Generate the migration from `journalTables()`: run `drizzle-kit generate` and review the SQL. Every statement is additive. Old rows get `enqueued_at` at migration time, and no history is invented for them. Dead rows that exist already stay retryable.

Migrate first. Then roll the workers. An old worker on the new schema still works: it does not write attempt rows and it deletes a job on success, as before, so it archives nothing until it is replaced. A new worker on the old schema fails at the first claim, so never roll workers first.

**Rollout order.** Migrate first. Then roll the workers. Then roll the processes that call `runAfter`. This order makes sure a queue row always has a worker. It is not a safety rule: an old worker cannot claim a queue row. To roll back, stop the producers first and let the new workers drain. Never restore `NOT NULL` while queue rows exist.

A job row leaves `journal_jobs` when its handler succeeds. The table holds only pending and dead work. What happens to the finished job is the retention policy's business: see [Retention and archive](operations.md#retention-and-archive). The event row is the lasting record.

An entity table needs a string key column that is primary or unique (`id` by default) and `version integer not null default 0`.
