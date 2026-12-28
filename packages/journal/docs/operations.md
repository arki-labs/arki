# Hooks, operating the jobs, retention and queue jobs

Watch and stop work, run the job table, keep or archive history, and send jobs to a queue.

Contents:

- [Operating the jobs](#operating-the-jobs)
- [Retention and archive](#retention-and-archive)
- [Queue jobs in the jobs table](#queue-jobs-in-the-jobs-table)


The one way to watch or stop a run from outside is a hook: a wrapper that receives the context and `next`. Register at boot, before any work.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
journal.hooks.command.around(async (ctx, next) => {
  // ctx: { name, input, meta, commandId, correlationId }, frozen
  const span = tracer.startSpan(`command ${ctx.name}`, { attributes: { 'journal.correlation_id': ctx.correlationId } });
  try {
    await next();
  } finally {
    span.end();
  }
});
journal.hooks.effect.around(async (ctx, next) => {
  // ctx: { name, event, jobId, attempt }, frozen
  log.debug('effect %s attempt %d for %s', ctx.name, ctx.attempt, ctx.event.id);
  await next();
});
journal.hooks.step.around(async (ctx, next) => {
  // ctx: { workflow, version, runId, step, attempt, phase }, frozen; phase is 'do' (the body) or 'undo'
  const started = performance.now();
  await next();
  log.debug('step %s (%s) of %s took %d ms', ctx.step, ctx.phase, ctx.runId, performance.now() - started);
});
```

The rules, all enforced:

- Call `next` exactly once. A second call throws. Returning without calling it throws: throw before `next` to stop the run instead.
- A rejection of `next` is the hook's rejection too. A hook that catches it and returns still fails, with the original error: a rolled-back command cannot look like a success to the caller.
- The context is frozen, and the result is the handler's own. A hook cannot change the input or the result.
- Hooks run in registration order, the first one outermost. Command hooks run inside the transaction, around the handler, so a throw rolls the command back cleanly; a child run is wrapped again, with its own `commandId` and the same `correlationId`. Effect hooks run inside the lease, around the handler, so a throw fails the job like a handler failure: it is retried with backoff and recorded on the job row.
- Step hooks wrap each workflow step body and each undo, inside the `journal.step` span, so a span a hook starts is a child of the step. They see no input and no result, as the span does. A throw fails that attempt of the step like a throw from the body: it is retried with the step's `retry`. A step's `when` and `key` functions run outside them. A node with no body of its own (a `sleep`, a `waitFor`, the start of a `child` or a `map`) is not wrapped.
- Registration is frozen once the journal has run a command, a drain or a worker. A later `around` throws `BAD_DEFINITION`. Step hooks are frozen by the first drain or worker. In a Dot app, a unit that needs the journal attaches in `boot`, which runs before the worker starts.

## Operating the jobs

A job is in one of four states. The state comes from the database clock.

- `ready`: due now, waiting for a worker.
- `delayed`: waiting for its due time.
- `running`: a worker holds its lease.
- `dead`: the worker gave up, because the effect's `retry` said stop (after 8 tries by default, or after one for a returned failure). `lastError` says why.

`pending` means `ready`, `delayed` and `running` together. It is the default filter. `all` adds the dead ones.

**Reads.** They take the root database. A list returns `{ jobs, next }`. `next` is an opaque cursor: pass it back as `after` for the next page, and never build or read it yourself. It is `null` on the last page. A page has 100 jobs by default and at most 200; a larger `limit` is `BAD_ARGUMENT`. The cursor holds the exact Postgres timestamp, so paging never repeats or skips a row.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const { jobs, next } = await journal.jobs(db, { status: 'dead', effect: 'sendWelcomeMail', limit: 50 });
const second =
  next === null
    ? undefined
    : await journal.jobs(db, { status: 'dead', effect: 'sendWelcomeMail', limit: 50, after: next });

const detail = await journal.job(db, 'job_abc'); // the row and its state, the event header, attemptLog, the latest operations; undefined if gone
const counts = await journal.jobCounts(db); // per effect or job name: ready, delayed, running, dead, oldestDeadAt
const history = await journal.jobOperations(db, { limit: 20 }); // newest first, same { ..., next } paging
```

`effect` filters effect rows by effect name. `job` filters queue rows by job name. `journal.job` never reads the event payload, only its header. `journal.jobOperations(db, { jobId, limit, after })` lists who did what, newest first.

**Verbs.** Every verb that changes a job takes `op` as its last argument: `{ actor, reason?, executionId? }`. `actor` is a free string you own (a user id, a script name) and must not be empty. `executionId` is the Foreman execution that asked, when there was one. Each verb that changes something writes exactly one row to `journal_job_operations` in the same transaction, so the audit and the change commit together or not at all. A verb that changes nothing writes no row.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const op = { actor: user.id, reason: 'provider outage' } as const;

await journal.retry(db, jobId, op); // dead -> pending, due now, attempts and lease cleared, workers woken
await journal.discard(db, jobId, op); // dead job leaves the hot table, archived as 'discarded'
await journal.cancel(db, jobId, op); // ready or delayed job leaves the hot table, archived as 'cancelled'
await journal.retryDead(db, { ids: [firstId, secondId] }, op); // or { effect: 'sendWelcomeMail', limit: 200 }
await journal.purgeDead(db, { olderThan: new Date(Date.now() - 45 * 86_400_000), limit: 500 }, op);
const { jobId: replayedId } = await journal.replayJob(db, archivedId, op); // a NEW job from an archived one
```

Each of `retry`, `discard`, `cancel` and `replayJob` returns `{ operationId }` (`replayJob` also returns the new `jobId`). They throw a `JournalError`:

| Code              | When                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `JOB_NOT_DEAD`    | `retry` or `discard` on a job that is not dead. Retrying a live job would run it twice.  |
| `JOB_NOT_PENDING` | `cancel` on a job that is dead or gone.                                                  |
| `JOB_RUNNING`     | `cancel` on a job a worker holds. Deleting it would not stop its work.                   |
| `JOB_EXISTS`      | `replayJob` while an unfinished job holds the same dedupe key.                           |
| `BAD_ARGUMENT`    | A bad `limit`, a bad cursor, an empty `actor`, or a `purgeDead` bound that is too short. |

Bounds on the batch verbs:

- `retryDead` takes either `ids` (at most 500) or a filter over dead jobs, oldest dead first: `effect`, `job`, `deadBefore`, `limit` (default 100, at most 500). With `ids` it is all or nothing: if one id is not dead, nothing changes. It returns `{ ids, operationId }`. `operationId` is `null` when nothing matched.
- `purgeDead` takes `olderThan` and a `limit` (default 1000, at most 5000). It refuses an `olderThan` that is newer than `retention.retryableFor` allows, with `BAD_ARGUMENT`: that would remove dead jobs an operator may still retry. It moves matching dead jobs to the archive, or deletes them, as the retention policy says. It returns `{ archived, deleted, operationId }`.

**`replayJob` is not `retry`.** `retry` brings back the same job with the same id. `replayJob` makes a new job from a finished job in the archive: same effect or job name, same input, a new id. A provider that deduped on the old `jobId` will not dedupe this run, so its side effect may happen twice. Use it only when you know the first run did not do its work. The new row has `replay_of` set to the archived id, and the operation row says `replay`. It is called `replayJob` because `journal.replay` already rebuilds an entity from its events.

**The audit.** `journal_job_operations` keeps one row per verb: `action`, `actor`, `reason`, `executionId`, the job ids it touched, how many, and when. Discard, cancel and purge archive the job with its attempt log first, so nothing an operator removed is gone. The retention sweeper writes its own rows with the actor `system:retention`. How long the audit lives is `retention.operations` (default `'forever'`).

`journal.strandedJobs(db, { jobs })` finds pending jobs that nothing in this process can run. It returns a list of `{ kind: 'effect' | 'queue', name, jobs }`: the kind of row, the effect or job name, and how many rows wait. Queue rows are counted only when you pass the runner as `jobs`. The journal cannot judge a queue job name without it.

## Retention and archive

A finished job does not have to disappear. Three tables hold the story, each with its own clock.

- `journal_jobs` is the hot table. It holds work that can still run (pending) or be retried (dead). A job row used to be deleted when its handler succeeded. Now the success moves it to the archive, if the policy says to keep it.
- `journal_job_archive` holds finished jobs, with their attempts folded in as `attempt_log`. Its `outcome` is `completed`, `dead`, `discarded` or `cancelled`. Each row has a `keep_until` time, worked out from the policy when the row was archived, so every cleanup is a plain comparison.
- `journal_job_operations` holds who did what (see [Operating the jobs](#operating-the-jobs)).

A third helper table, `journal_job_attempts`, has one row per try. It lives and dies with the hot job row.

Move on success is one statement under the lease fence: the fenced `DELETE` feeds the archive `INSERT`. A worker that lost its lease archives nothing.

**The policy.** Give it to `initJournal`, next to `tables`. Every field is optional. `retention.workflows` is the policy for finished workflow runs (see [Workflows](parallel-branches.md#retention)).

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import { ndjsonArchiveSink } from '@arki/journal';

export const sendWelcomeMail = j
  .effect(
    'sendWelcomeMail',
    user,
    { mailer: need<Mailer>() },
    {
      UserSignedUp: (e, { jobId, mailer }) => mailer.send({ to: e.data.email, idempotencyKey: jobId }),
    },
  )
  .withSchedule({ retention: { completed: '1d' } }); // this effect keeps finished rows one day

export const auditTrail = j
  .effect('auditTrail', order, { OrderPlaced: (e, { db }) => writeAudit(db, e) })
  .withSchedule({ retention: { completed: 'untilExported' } }); // kept only until the sink has it

export const j = initJournal({
  tables,
  meta: z.object({ actorId: z.string() }),
  retention: {
    retryableFor: '30d', // a dead job stays retryable this long
    archive: {
      completed: '7d',
      dead: { age: '90d', max: 50_000 }, // dead, discarded, cancelled
      sink: ndjsonArchiveSink({ put: (key, body) => storage.put(key, Buffer.from(body)), prefix: 'journal/archive' }),
    },
    operations: 'forever',
    sweep: { every: '1h', batch: 1000 },
  },
});

// The effects are defined on this `j`, then composed.
export const journal = j.compose({ effects: [sendWelcomeMail, auditTrail], services: { mailer } });
```

`journal.retention` is the policy after parsing, with the defaults filled in. The worker, the verbs and the Foreman module all read it.

| Setting             | Default                        | Meaning                                                                              |
| ------------------- | ------------------------------ | ------------------------------------------------------------------------------------ |
| `retryableFor`      | `'30d'`                        | How long a dead job stays in the hot table, retryable. Then the sweeper archives it. |
| `archive.completed` | `'7d'`                         | How long a successful job is kept.                                                   |
| `archive.dead`      | `'90d'`                        | How long a dead, discarded or cancelled job is kept.                                 |
| `archive.sink`      | none                           | Where archive rows go after the table.                                               |
| `operations`        | `'forever'`                    | How long the operations audit is kept.                                               |
| `sweep`             | `{ every: '1h', batch: 1000 }` | How often the sweeper runs, and how many rows each step takes. `false` turns it off. |

**`Keep` has these forms.** It is used for `completed`, `dead` and `operations`:

| Value                                             | Meaning                                                                                                                                                               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `false`                                           | Never written. The job is deleted the moment it finishes, as before.                                                                                                  |
| `'forever'`                                       | Kept until someone deletes it.                                                                                                                                        |
| `'untilExported'`                                 | Kept only until the sink has it, then deleted. Needs `archive.sink`, or `compose` throws `BAD_DEFINITION` at boot and names the effect. Not allowed for `operations`. |
| `'30d'`, `'12h'`, `'90m'`, or seconds as a number | Kept this long.                                                                                                                                                       |
| `{ age: '90d', max: 50_000 }`                     | Kept this long, and at most `max` rows per outcome and per effect or job name. The oldest go first. `age` may be `'forever'`.                                         |

A bad age is `BAD_DEFINITION`. `sweep.every` of `0` is too.

**Per effect and per queue job.** An effect overrides the journal with `withSchedule({ retention })`. It takes `completed`, `dead` and `retryableFor`, with the same `Keep` forms. A queue job sets the same thing with `.options({ retention })` in `@arki/queue`; the outbox runner passes it to the journal under the job name. The order is: the effect or job, then the journal, then the default. A single job row cannot set its own retention.

**The sweeper.** Every running worker ticks every `sweep.every`. The first tick comes one interval after the worker starts. A tick runs four steps in this order:

1. `purgeDead`: dead jobs older than `retryableFor` move to the archive (or are deleted).
2. `exportArchive`: unexported archive rows go to the sink.
3. `pruneArchive`: rows past `keep_until` are deleted, then the oldest rows beyond any `max`. `'untilExported'` rows go as soon as they are exported.
4. `pruneOperations`: only when `operations` is not `'forever'`.

Each step takes at most `sweep.batch` rows. A failing step is logged and the next step runs. A step that fills its batch logs a warning: the backlog is growing. Several workers can sweep at once, because rows are taken with `FOR UPDATE SKIP LOCKED`. Steps 1 to 3 write one operation row each when they did something, with the actor `system:retention`. Step 4 writes none, because recording its own deletion would never end.

**An app that schedules the sweep itself.** Set `sweep: false`, and call the three verbs from your own schedule. Each one is public and takes `op` as its last argument; without it the actor is `system:retention`.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// initJournal({ tables, retention: { sweep: false, archive: { sink } } })
await journal.purgeDead(db, { olderThan: new Date(Date.now() - 30 * 86_400_000) }, { actor: 'cron:journal' });
await journal.exportArchive(db, { limit: 1000 }, { actor: 'cron:journal' });
await journal.pruneArchive(db, { limit: 1000 }, { actor: 'cron:journal' });
await journal.pruneOperations(db, { limit: 1000 }); // no op: it records nothing
```

Each takes at most 5000 rows per call.

**Sink guarantees.** The table is always the first stop. A sink cannot join a Postgres transaction. `'untilExported'` is how an app keeps rows only elsewhere.

- At-least-once. A row's `exported_at` is set only after `sink.write` resolved. A crash between the write and the mark sends the batch again. Dedupe on the row `id`.
- Never prune unexported. While a sink is set, no row is deleted before `exported_at` is set, whatever its age or `max`. A sink that throws leaves the batch unexported and logs a warning. The table grows instead of losing data. `journal.archiveStatus(db)` shows `rows`, `unexported`, `oldestUnexportedAt` and `pastKeepUntil`.
- Ordered inside a batch by `archived_at`, then `id`. There is no order across workers.

**`ndjsonArchiveSink({ put, prefix? })`** writes one NDJSON file per batch: one JSON line per job. The key is `<prefix>/YYYY/MM/DD/<first archived_at in ms>-<first id>.ndjson` in UTC. `prefix` defaults to `journal-archive`. `put(key, body)` is any function that stores a file, so `@arki/fs` fits with no dependency, as above. A store that overwrites by key makes a resent batch harmless.

**Reading the archive.** `journal.archivedJobs(db, { outcome, effect, job, limit, after })` pages finished jobs, newest first, with the same `{ jobs, next }` shape. `journal.archivedJob(db, id)` returns one with its attempt log, or `undefined`. The archive keeps `args` as the hot table does. A `'untilExported'` row is gone from the table once exported: read the file.

## Queue jobs in the jobs table

A queue row is a job that carries no event. An app writes it in its own transaction, so the job exists if and only if the business write commits. The row sits in `journal_jobs` next to the effect rows. `kind` tells them apart: `'effect'` or `'queue'`.

The journal only stores and claims queue rows. It does not know what a job does. A `JobRunner` does. It is a small port: `names`, `run(job, { db, signal })` and `retryDelay(job, error)`. The typed way to write and run these rows is `@arki/queue/outbox`: `runAfter(tx, job, args)` writes the row, and `outboxRunner` is the runner. See the `@arki/queue` README.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import { listenOnPool } from '@arki/db/pg';

const worker = journal.worker(db, {
  listen: listenOnPool(db.$client, journal.wakeChannel),
  jobs: outboxRunner({ registry: jobs, context: () => ({ db }) }),
});
```

The two lanes side by side:

|                | Effect row                                          | Queue row                                    |
| -------------- | --------------------------------------------------- | -------------------------------------------- |
| `kind`         | `effect`                                            | `queue`                                      |
| Written by     | a journal write                                     | `runAfter(tx, job, args)` in any transaction |
| Needs an event | yes: its copy in `args` (and `effect`; `event_seq` when the event is stored) | no (`job_name`, `args`)                      |
| Run by         | the effect handler in the journal                   | the `jobs` runner                            |
| Retry          | the effect's `retry`                                | the runner's `retryDelay`                    |
| Dedupe         | one row per event and effect                        | optional `dedupe_key`, per job name          |

What a queue row promises:

| Promise                 | Holds?          | Boundary                                                                                                                                                                       |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Atomic scheduling       | Yes             | The row and the business write share the transaction. A rollback removes both, savepoints included.                                                                            |
| Exactly-once enqueue    | Yes             | One row per awaited call in the committed transaction. With a key, one row per key among unfinished rows of that job.                                                          |
| Request idempotency     | No              | Two committed HTTP retries schedule twice, unless a key or a journal receipt covers the whole operation.                                                                       |
| No early visibility     | Yes             | Other connections cannot claim an uncommitted row.                                                                                                                             |
| At-least-once execution | Yes             | The row stays until the fenced ack. A crash between handler and ack runs it again. Pass the job id on as an idempotency key.                                                   |
| At-most-once execution  | No              | A job can run twice.                                                                                                                                                           |
| Eventual success        | No              | When the retry policy stops, the row is dead. List it with `journal.jobs(db, { status: 'dead' })`. `journal.retry(db, id, op)` requeues it with the same id.                   |
| Fenced state            | Yes             | Renew, ack and retry need the current lease token. A stale worker changes nothing. It cannot undo an external effect.                                                          |
| Due time                | Lower bound     | `available_at` is the transaction's `now()` plus the delay. A long transaction uses part of the delay. A job can run late by up to `pollMs` without a listener, or under load. |
| Order                   | None            | Among due rows: higher priority first, then oldest due time. `SKIP LOCKED` is not FIFO. Strict priority can starve low rows.                                                   |
| Lease                   | 60 s by default | Renewed every 30 s while the handler runs. A stalled worker loses the row after one full lease.                                                                                |
| Cross-process wake      | Yes             | `pg_notify` on `journal.wakeChannel`. It is lossy. Polling is the safety net.                                                                                                  |
| Cancel                  | Pending only    | A running row finishes.                                                                                                                                                        |

Rules:

- A worker without `jobs` never claims a queue row. The claim filter is `effect IN (...)`, which never matches a NULL effect. An older worker is safe during a deploy.
- A worker with `jobs` claims only the names in `runner.names`. A row with another name waits. Rename a job and its old rows are stranded: version the names (`mail.welcome.v1`) instead.
- A row is deleted when its handler succeeds. A key dedupes among unfinished rows (pending, running, dead).
- `cancel(tx, id)` on the outbox deletes a row no worker holds.
