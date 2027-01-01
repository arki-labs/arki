# @arki/queue for agents

Read this file first. [`llms.txt`](../llms.txt) is the index. The [README](../README.md) is the long overview. If this guide and the code disagree, the code wins.

## The model

1. A job is a name, an input schema and a handler. `q.job.name(...).input(schema).handler(fn)` builds one.
2. `initQueue.context(createContext).create()` gives `q`. The context type is what `createContext` returns; it is read for its type only. Middleware wraps handlers and adds to the context. `.use(step(fn))` adds keys or refuses with a failure; `.use(around(fn))` wraps the handler. See [jobs.md](reference/jobs.md#middleware).
3. `q.registry({ ... })` groups jobs by feature.
4. The BullMQ lane stores jobs in Redis. `trigger()` and `queue().enqueue()` start them. `queueWorker` runs them.
5. The outbox lane stores jobs in your database, in the `journal_jobs` table of `@arki/journal`. `schedule.runAfter(tx, job, args)` starts them. The journal worker runs them.
6. Both lanes take the same job definitions and the same registry. A handler sees the same `ctx` on both.

## Task map

### Define a job

```ts skip="excerpt: it uses names this page does not define"
const q = initQueue.context((context: { db: AppDb }) => context).create();

export const welcome = q.job
  .name('mail.welcome.v1')
  .input(z.object({ userId: z.string() }))
  .handler(async ({ userId }, ctx) => {
    await sendWelcome(userId, { idempotencyKey: ctx.job.id });
  });

export const jobs = q.registry({ welcome });
```

### Schedule a job in the same transaction

```ts skip="excerpt: it uses names this page does not define"
import { outbox, outboxRunner } from '@arki/queue/outbox';

export const schedule = outbox({ tables }); // tables from journalTables()

export const register = (db: AppDb, userId: string) =>
  db.transaction(async tx => {
    await users.withTx(tx).create({ id: userId });
    await schedule.runAfter(tx, welcome, { userId }, { key: `welcome:${userId}` });
  });

// In the worker process: the journal worker plus one option.
const worker = journal.worker(db, { jobs: outboxRunner({ registry: jobs, context: () => ({ db }) }) });
```

Options: `runAfter(tx, job, args, { delayMs, key, priority })`, `runAt(tx, job, args, date, { key, priority })`, `cancel(db, id)`.

Rules:

- Pass `tx`, never `db`.
- Pass `ctx.job.id` on as the idempotency key. The job runs at least once.
- Args are plain JSON. No `Date`, `Map`, `bigint` or class instances.
- `key` dedupes among unfinished rows of the same job. It does not make an HTTP retry safe by itself.
- The delay counts from the start of the transaction.
- Order is not promised. High priority can starve low priority.
- Version the job name. A renamed job leaves stranded rows (`journal.strandedJobs(db, { jobs })`).
- The app needs the journal migration (`drizzle-kit generate`). Roll out: migrate, workers, producers.

### Recover jobs after a worker dies

Follow [Recover jobs](recipes/recover-jobs.md). It names the setting that decides how long a dead worker's claim lasts on each lane.

### Dot

```ts skip="excerpt: it uses names this page does not define"
import { jobs, outboxJobs, outboxPlugin } from '@arki/queue/dot';

// Process that schedules: mount the unit, which provides the `schedule` service.
defineApp('signup-api').infra(database, scheduling).features([signup]);

// Worker process: the same features, plus the journal worker.
defineApp('signup-worker')
  .infra(database, scheduling, journal({ j }))
  .features([signup])
  .entrypoints(journalWorker({ listen, jobs: outboxJobs({ needs: {}, context: ({ db }) => ({ db }) }) }));
```

Here `scheduling` is `outboxPlugin({ tables })`. A feature lists its jobs with `jobs(q.registry({ welcome }))` in `.entrypoints(...)`. The worker manifest lists `<job>.consume` under the unit `journal-worker`. For the Redis lane use `queue(...)` and `queueWorker(...)` from the same entry.

## Rules that bite

- A job can run more than once. Pass `ctx.job.id` to every external system as its idempotency key.
- Return expected refusals as `@arki/failure` values. A throw is a defect and follows the job's retry (`upTo(2)` runs it up to 3 times). A returned failure retries only what `.options({ retry: ... .while(Definition) })` selects.
- `trigger()` and `enqueue()` return an id or a `JobTriggerFailure`. Check the result before you use the id.
- `QueueAcceptanceUnknown` means the acknowledgement was lost. Look for the job by its key before you send it again.
- A job name is its queue name. Use dots, never a colon: BullMQ refuses `:` and pg-boss accepts only letters, digits, `_`, `-`, `.` and `/`. A literal name with `:` does not compile, for a job or a schedule.
- Version job names (`mail.welcome.v1`). A worker claims only the names its registry knows.
- `runAfter(tx, ...)` takes a transaction, never the root database (`OUTBOX_E001`).
- Outbox args are stored as plain JSON.
- A flow is a tree. A step can be the dependency of at most one other step (`ARKI_QUEUE_E017`).
- Middleware calls `next()` once and returns refusals directly.
- A worker that dies mid-job is recovered by the lane it ran on. See [Recover jobs](recipes/recover-jobs.md).

## Errors

### Outbox errors (thrown)

Each error has a `code` and a `.remediation`. Test with `isOutboxError(e)`.

| Code          | Name               | Cause                                                                    |
| ------------- | ------------------ | ------------------------------------------------------------------------ |
| `OUTBOX_E001` | `notInTransaction` | `runAfter` got the root database. Pass `tx`.                             |
| `OUTBOX_E002` | `badArgs`          | The args do not pass the job's input schema.                             |
| `OUTBOX_E004` | `badTiming`        | Bad `delayMs`, invalid `Date`, or a priority outside `QUEUE_PRIORITIES`. |
| `OUTBOX_E005` | `badStoredArgs`    | Stored args no longer pass the schema. The job goes dead at once.        |
| `OUTBOX_E006` | `unknownJob`       | A job name is not in the registry.                                       |
| `OUTBOX_E007` | `duplicateName`    | Two jobs in the registry share a name.                                   |
| `OUTBOX_E008` | `conflictRowMissing` | A keyed write hit its key, but the row was removed meanwhile. Run the transaction again. |

### Configuration and middleware errors (thrown)

Each error has a `code` and a `remediation`. Match on `code`, never on the message.

- `QueueConfigError` (`QUEUE_CONFIG_ERROR_CODES`) is thrown before any connection opens.
  - `ARKI_QUEUE_E021`: the connection URL is not `redis://` or `rediss://`.
  - `ARKI_QUEUE_E022`: the connection URL has a `?query` or `#fragment`. Pass other options as a `RedisOptions` object.
  - `ARKI_QUEUE_E023`: the connection URL has no host, or a port outside 1 to 65535.
  - `ARKI_QUEUE_E024`: the connection URL path is not a database number.
  - `ARKI_QUEUE_E025`: a pg-boss schema name is not letters, digits and `_`.
- `QueueMiddlewareError` (`QUEUE_MIDDLEWARE_ERROR_CODES`) is thrown inside the job run, so the job fails with `UnexpectedDefect`.
  - `ARKI_QUEUE_E026`: a middleware called `next()` twice.
  - `ARKI_QUEUE_E027`: a middleware returned neither `next()`'s result nor a failure.
  - `ARKI_QUEUE_E028`: a middleware changed `next().output`. Return a failure instead.

### Returned outcomes

`executeJob` preserves the exact handler return union plus canonical input/cancel/deadline/defect failures. BullMQ and pg-boss both persist refusals as failed deliveries. Default retry never repeats a returned refusal, but it does retry a thrown error (it is reported as `UnexpectedDefect`, judged as the throw); use `.options({ retry: backoff.constant(100).upTo(2).while(TransientFailure) })` for selected definitions. Outbox passes returned outcomes directly to Journal before acknowledgement.

`trigger` and job `enqueue` return an id or `JobTriggerFailure`; export `JOB_TRIGGER_FAILURES` into the calling transport's error map (a contract that reaches the browser imports it, and `queueJobId`, from `@arki/queue/contract`: the root pulls in bullmq). A lost enqueue acknowledgement is `QueueAcceptanceUnknown`, so inspect the idempotency key before replay. See the README upgrade section before changing runtime-local persisted messages.

Use `timeoutMs` and honor `ctx.signal`. Deadline/cancellation waits for settlement; external effects still require idempotency after a crash. Telemetry configuration belongs in the app; the worker restores producer context and records an execution span by default.

A middleware can return a defined failure directly: `q.middleware(async () => AccessRefused())`. `.use()` adds that exact failure to the job output union; returning it stops before the handler. `next()` retains its `{ ctx, output }` protocol and may be called once. A malformed middleware result becomes `UnexpectedDefect`. Retry keys `attempts`/`backoff` belong to the shared `retry` option and cannot be overridden through native BullMQ options. Flow data mappers declare job input only; mapper defects/refusals fail submission before opening Redis.

### Queue client diagnostic

A worker without its queue client raises `ARKI_QUEUE_E019` (`QUEUE_PLUGIN_ERROR_CODES.clientMissing`). Mount `queue({ connection })` before features and worker startup. A worker that starts in the background (the default) and fails to start (Redis down, a context factory that throws) is logged at error level and `stop()` returns `queue.worker_start_failed`; pass `blocking: true` to fail `app.start()` instead. `ARKI_QUEUE_E006` remains the missing-name builder diagnostic; older releases used it for both conditions.

## Verify

```sh
turbo run build typecheck lint test --filter=@arki/queue
cd packages/queue && bun run test:docs
dot explain --json | jq .data.services   # in an app using @arki/queue/dot: lists the queue and schedule services
dot doctor --json | jq .data             # in that app: no missing queue service (ARKI_QUEUE_E019 if a worker has no client)
```
