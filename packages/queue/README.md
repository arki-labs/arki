# @arki/queue

> Typed background jobs on Redis, on Postgres-in-process, or as a database row.

`@arki/queue` runs work in the background. You write a job once: a name, an input schema and a handler. Use it for mail, imports and anything slow that must not block a request.

A **lane** is where jobs are stored and who runs them. There are three: BullMQ on Redis, pg-boss on PGlite (a Postgres that runs in your process, no Redis), and the outbox (a row in your own database that commits with your transaction). Handlers see the same `ctx` on every lane.

- Input is checked by any Standard Schema (Zod, Valibot, ArkType). Bad input comes back as a failure value, not a throw.
- Retries are one `backoff` value. A thrown error follows the retry. A returned failure does not, unless `.while(...)` selects it.
- It also has cron schedules, flows, middleware, and a Dot adapter (`@arki/queue/dot`).

## Install

```sh
bun add @arki/queue @arki/failure zod @electric-sql/pglite
# or
npm install @arki/queue @arki/failure zod @electric-sql/pglite
```

The Quick start uses `zod` for the input schema and `@electric-sql/pglite` for the in-process lane. `@arki/dot` and `@arki/admin` are optional: install `@arki/dot` for `@arki/queue/dot`, and `@arki/admin` for `@arki/queue/foreman` (Foreman is the admin screen for failed jobs). The BullMQ lane needs a Redis server. The outbox lane needs a database with the `@arki/journal` tables.

## Quick start

This runs a job on the `runtime-local` lane: pg-boss on an in-memory PGlite database. It needs no Redis and no Docker.

This runs a job on the `runtime-local` lane: pg-boss on an in-memory PGlite database. It needs no Redis and no Docker.

```ts run expect
import { PGlite } from '@electric-sql/pglite';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { createRuntimeLocalQueueInstance, initQueue } from '@arki/queue/runtime-local';

const q = initQueue.context((context: { greeting: string }) => context).create();
const done = Promise.withResolvers<void>();

const welcome = q.job
  .name('mail.welcome.v1')
  .input(z.object({ userId: z.string() }))
  .handler(async (data, ctx) => {
    console.log(`${ctx.greeting}, ${data.userId}`);
    done.resolve();
    return { sent: true };
  });

const pglite = new PGlite();
const queue = createRuntimeLocalQueueInstance({ pglite, createContext: () => ({ greeting: 'Welcome to Analytical Pizza' }) });
await queue.register(q.registry({ welcome }));
await queue.start();

orThrow(await welcome.trigger({ userId: 'usr_ada' }));
await done.promise;
await queue.stop();
await pglite.close();
```

```text
Welcome to Analytical Pizza, usr_ada
```

## When not to use this

- You need a job to start only if your database write commits, and you do not want Redis. Use the outbox lane (`@arki/queue/outbox`). It is part of this package.
- You need a general workflow engine. A flow here is a BullMQ tree: a step has at most one dependent. There are no loops and no fan-out.
- You need exactly-once effects. Every lane delivers at least once. Make the effect safe to repeat.
- You run on a platform with no long-lived process, such as a pure edge function. A worker is a process that stays up.

## Runtime support

Node 22.12 or newer, Bun and Deno. The package ships compiled JavaScript. The full table, and what each lane needs, are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Send a job to a worker

That is the quick start: `welcome.trigger({ userId })` returns a job id, or a failure value you can check.

### Retry with a backoff

Give the job a `retry` option. This one waits 1 second, then 2, up to 30 seconds, and tries 5 times in all.

```ts
import { z } from 'zod';

import { backoff } from '@arki/queue';
import { initQueue } from '@arki/queue/runtime-local';

const q = initQueue.create();

export const syncCalendar = q.job
  .name('calendar.sync.v1')
  .input(z.object({ userId: z.string() }))
  .options({ retry: backoff.exponential({ base: 1_000, max: 30_000 }).upTo(4) }) // 5 tries in all
  .handler(async data => ({ synced: data.userId }));
```

### Run the same job on Redis

Build the queue with `q.createQueue` instead of `createRuntimeLocalQueueInstance`. The job does not change.

```ts
import { initQueue } from '@arki/queue';

const q = initQueue.context((context: { greeting: string }) => context).create();

export const queue = q.createQueue({
  connection: 'redis://localhost:6379',
  createContext: () => ({ greeting: 'Welcome to Analytical Pizza' }),
});
// then: await queue.register(q.registry({ welcome })); await queue.start();
```

For a worker that dies mid-job, see [Recover jobs](./docs/recipes/recover-jobs.md).

## Choose a lane

|                            | `job.trigger()` / `queue().enqueue()` | `runtime-local`                   | `schedule.runAfter(tx, ...)`        |
| -------------------------- | ------------------------------------- | --------------------------------- | ----------------------------------- |
| Stored in                  | Redis                                 | PGlite                            | your database, in your transaction  |
| Rolls back with your write | no                                    | no                                | yes                                 |
| Needs Redis                | yes                                   | no                                | no                                  |
| Flows                      | yes                                   | no                                | no                                  |
| Runs on                    | `queueWorker`                         | `createRuntimeLocalQueueInstance` | `journalWorker` or `journal.worker` |

## Steps and arounds

`.use(step(fn))` and `.use(around(fn))` run plain functions around a job's handler. A step reads the context and returns keys to add, or a failure to refuse the job. An around wraps everything after it.

- **The old standard middleware is gone:** `timingMiddleware`, `loggingMiddleware`, `errorHandlingMiddleware`, `validationMiddleware`. Timing and logging are `logHandlers()` from `@arki/dot`. Error reports are `reportErrors()` from `@arki/dot`. Validation is `.input(schema)`. A time limit is `options.timeoutMs`. A per-job logger is a `step`.

The full model is in [Jobs, middleware and retries](./docs/reference/jobs.md).

## Recover a worker that dies

[Recover jobs](./docs/recipes/recover-jobs.md) shows a worker dying mid-job:

```ts from="examples/recover-jobs.ts#recover"
import { PGlite } from '@electric-sql/pglite';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { createRuntimeLocalQueueInstance, initQueue } from '@arki/queue/runtime-local';

const q = initQueue.create();
const finished = Promise.withResolvers<void>();

const ship = q.job
  .name('orders.ship')
  .input(z.object({ orderId: z.string() }))
  // A claim that is not settled within 1 second means the worker is dead.
  .options({ runtimeLocalOptions: { expireInSeconds: 1 } })
  .handler(async (data, ctx) => {
    const attempt = ctx.job.attemptsMade + 1;
    console.log(`claimed ${data.orderId}, attempt ${attempt}`);
    // The first claim never settles, like a worker killed in the middle of the job.
    if (attempt === 1) await new Promise<never>(() => {
      /* never settles: this attempt hangs until the process is stopped */
    });
    console.log(`shipped ${data.orderId}`);
    finished.resolve();
    return { shipped: true };
  });

const queue = createRuntimeLocalQueueInstance({
  pglite: new PGlite(),
  createContext: () => ({}),
  // Look for dead claims every second. The default is every 60 seconds.
  superviseIntervalSeconds: 1,
  maintenanceIntervalSeconds: 1,
  monitorIntervalSeconds: 1,
});
await queue.register({ ship });
await queue.start();
orThrow(await ship.trigger({ orderId: 'ord_1' }));
await finished.promise;
// The first handler never settles, so a graceful stop would wait for it. Exit instead.
process.exit(0);
```

## Observability

Spans (OpenTelemetry API only, tracer `@arki/queue`; nothing is exported until the app configures an SDK):

| Span | When | Attributes |
| --- | --- | --- |
| `queue.enqueue` (producer) | each single-job enqueue: validation, id generation and provider acceptance, an unavailable transport included | `messaging.destination.name` (the declared job name), `failure.code` on failure |
| `queue.flow.enqueue` (producer) | each flow enqueue: validation, tree mapping and the atomic submission | `messaging.destination.name` (the flow name), `failure.code` on failure |
| `queue.execute` (consumer) | each worker delivery (BullMQ, pg-boss and outbox runner) | `messaging.destination.name`, `queue.attempt`, `failure.code` on a refusal or failure |

Only a fault (status 500 or higher) sets error status; a 4xx refusal leaves it unset. The producer span's context travels in the message (W3C propagation, so the app must configure a propagator) and `queue.execute` continues it. A message with no producer trace starts a new trace: `queue.execute` is then a root span, never a child of whatever started the worker (in Dot, the `dot.unit.start` span). In a Dot app, a job enqueued by a usecase nests under the `feature.<feature>.<usecase>` span. Job input, results and ids are never recorded. Details: [jobs reference](docs/reference/jobs.md).

Metrics: none. Use your backend's own queue metrics (BullMQ, pg-boss) for depth and latency.

Not instrumented: job and flow builders and cron patterns — pure declarations with no I/O. The Bull Board UI (`createBoard`) — an operator screen whose HTTP requests the host server spans.

Debug logs use the `arki:queue` category. Show them with `DEBUG=arki:queue`.

## Failure behaviour

A refusal you expect is a returned value. A bug in your declaration is a thrown error with a code. Never match on the message.

| Where | Failure | When | What you do |
| --- | --- | --- | --- |
| `trigger()`, job `enqueue()` | `JobTriggerFailure` (from `JOB_TRIGGER_FAILURES`); bad input is `InvalidInput` | A refusal you can expect. | Read the failure's `code` and `remediation`. |
| Flow `enqueue()` | A failure from `FLOW_ENQUEUE_FAILURES` | A refusal you can expect. | Read the failure's `code` and `remediation`. |
| `trigger()` | `QueueUnavailable` | No queue was started. | Register and start the queue first. |
| `trigger()` | `QueueAcceptanceUnknown` | The acknowledgement was lost. The job may be queued. | Look the job up by its key before you send it again. |
| Handler returns a failure | its own code | The job fails. Code, status and data are stored. | It is not retried unless `.while(Definition)` selects it. |
| Handler or middleware throws | `UnexpectedDefect` | A bug in the handler. | The throw follows the retry: `upTo(2)` runs it up to 3 times. |
| Handler passes `timeoutMs` | `Deadline` | `ctx.signal` aborts. | Honour the signal in the handler. |
| Declaration (thrown) | `ARKI_QUEUE_E001` | The worker did not start within its timeout. | Check Redis and the context factory. |
| Declaration (thrown) | `ARKI_QUEUE_E002` | The queue was started twice. | Start it once. |
| Declaration (thrown) | `ARKI_QUEUE_E003` | The queue was stopped before it started. | Start it first. |
| Declaration (thrown) | `ARKI_QUEUE_E006` | A job, schedule or flow has no name. | Give it a non-empty name. |
| Declaration (thrown) | `ARKI_QUEUE_E007` | A handler came before its input schema. | Call `.input(schema)` first. |
| Declaration (thrown) | `ARKI_QUEUE_E008` | A flow has no steps. | Add at least one `.step(...)`. |
| Declaration (thrown) | `ARKI_QUEUE_E009` | A flow step depends on a step that is not declared. | Use only step ids from the same flow. |
| Declaration (thrown) | `ARKI_QUEUE_E010` | Flow steps depend on each other in a circle. | Remove the cycle. |
| Declaration (thrown) | `ARKI_QUEUE_E011` | A cron interval or time is out of range. | Pass values within the helper limits in the message. |
| Declaration (thrown) | `ARKI_QUEUE_E012` | A schedule that wraps a job has its own `.use()`. | Put the middleware on the job. |
| Declaration (thrown) | `ARKI_QUEUE_E013` | Two schedules have the same name. | Give each a distinct `.name(...)`. |
| Declaration (thrown) | `ARKI_QUEUE_E017` | A flow step has more than one dependent. | Reshape the flow into a tree. |
| Declaration (thrown) | `ARKI_QUEUE_E018` | The flow `enqueue` input does not match the flow schema. | Pass input the flow schema accepts. |
| Declaration (thrown) | `ARKI_QUEUE_E019` | The queue client is missing. | Mount the queue unit before the one that uses it. |
| Declaration (thrown) | `ARKI_QUEUE_E020` | A job name has a character the backend refuses (such as `:`). | Use letters, digits and `_ - . /`, for example `orders.process`. |
| Configuration (thrown) | `ARKI_QUEUE_E021` | The connection URL is not `redis://` or `rediss://`. | Use one of those two schemes. |
| Configuration (thrown) | `ARKI_QUEUE_E022` | The connection URL has a `?query` or a `#fragment`. | Remove it. Pass other options as a `RedisOptions` object. |
| Configuration (thrown) | `ARKI_QUEUE_E023` | The connection URL has no host, or a port outside 1 to 65535. | Give a host and a valid port. |
| Configuration (thrown) | `ARKI_QUEUE_E024` | The connection URL path is not a database number. | End it with `/N`, or leave the path empty. |
| Configuration (thrown) | `ARKI_QUEUE_E025` | A pg-boss schema name is not a plain SQL name. | Use letters, digits and `_`, not starting with a digit. |
| Middleware (thrown) | `ARKI_QUEUE_E026` | A middleware called `next()` twice. | Call `next()` once. |
| Middleware (thrown) | `ARKI_QUEUE_E027` | A middleware returned neither `next()`'s result nor a failure. | Return one of those two. |
| Middleware (thrown) | `ARKI_QUEUE_E028` | A middleware changed `next().output`. | Return `next()`'s result unchanged, or return a failure. |
| Foreman retry | `ARKI_QUEUE_E014` | The job changed after the preview was approved. | Refresh the preview and approve again. |
| Foreman retry | `ARKI_QUEUE_E015` | The job is no longer failed. | Refresh and pick a job that is still failed. |
| Foreman retry | `ARKI_QUEUE_E016` | The module has no queue under that key. | Use a registered queue key. |
| Outbox (thrown) | `OUTBOX_E001` | A write outside the business transaction. | Call `runAfter` or `runAt` inside `db.transaction`. |
| Outbox (thrown) | `OUTBOX_E002` | The args do not match the job input schema. | Pass args the schema accepts. |
| Outbox (thrown) | `OUTBOX_E004` | The delay, time or priority is invalid. | Use a non-negative integer delay, a valid `Date` and a `QUEUE_PRIORITIES` value. |
| Outbox (thrown) | `OUTBOX_E005` | Stored args do not match the registered schema. | Repair the row, or restore the old schema. Version job names when inputs change. |
| Outbox (thrown) | `OUTBOX_E006` | A row names a job the runner does not know. | Register the job in the runner's registry. |
| Outbox (thrown) | `OUTBOX_E007` | Two jobs in the outbox registry share a name. | Give each a unique name. |
| Outbox (thrown) | `OUTBOX_E008` | A keyed write hit its key, but the row was removed while the write ran. | Run the transaction again. |

Test an outbox error with `isOutboxError`. Codes not in the table are not used.

## Limits

- **Delivery is at least once.** After a worker dies, the job runs again from the start with `ctx.job.attemptsMade` one higher. Boundary: a handler that sends mail and then crashes before it settles sends the mail twice unless it passes `ctx.job.id` as the idempotency key.
- **A flow is a tree.** A step can be the dependency of one other step. A step that two steps depend on throws `ARKI_QUEUE_E017` at `.build()`.
- **Job names.** A job name is its queue name. BullMQ refuses a name with `:`. pg-boss accepts only letters, digits, `_`, `-`, `.` and `/`. `orders.ship` works on every lane. `q.job.name('orders:ship')` does not compile. A name with `:` held in a plain `string` throws `ARKI_QUEUE_E020` when the job is declared.
- **Runtime-local has no flows and no interval schedules.** It skips them with a warning. Use cron schedules.
- **Outbox args are plain JSON, at most 256 KiB** (`maxArgsBytes`). A `Date`, `Map`, `bigint` or class instance returns `schema.invalid_input`.
- **Outbox order is not promised.** Priority 1 to 10 picks the claim order, but `SKIP LOCKED` is not FIFO. A steady stream of high-priority rows can starve low ones.
- **An outbox delay starts with the transaction,** not with the commit. A job can also run late, by up to `pollMs` without a listener.
- **Recovery time depends on the lane.** BullMQ needs 30 to 60 seconds by default. pg-boss needs `expireInSeconds` (15 minutes by default) plus a supervise pass. See [Recover jobs](docs/recipes/recover-jobs.md).
- **Polling can delay a job** beyond its due time on `runtime-local`. Workers poll every 500 ms.

## Public imports

| Import | What it holds |
| --- | --- |
| `@arki/queue` | The core: `initQueue`, steps, `backoff`, cron helpers, job ids and the failure lists. |
| `@arki/queue/types` | The types only. |
| `@arki/queue/errors` | Failures that are safe in a browser, and the declaration error codes. |
| `@arki/queue/contract` | The trigger failures and job ids for oRPC contracts. Safe in a browser. |
| `@arki/queue/runtime-local` | The same builders on pg-boss and PGlite, with no Redis. |
| `@arki/queue/dot` | The adapters for `@arki/dot`. |
| `@arki/queue/outbox` | Jobs stored as database rows that commit with your transaction. |
| `@arki/queue/projection` | Builds a queue topology document from an app manifest. |
| `@arki/queue/foreman` | The `@arki/admin` module for failed jobs and retry. |

`llms.txt` lists every export per entry point.

## Documentation

- [Recover jobs after a worker dies](docs/recipes/recover-jobs.md): what recovers a job on each lane, with a runnable example.
- [Jobs, middleware and retries](docs/reference/jobs.md): builders, retry rules, telemetry, middleware, handler events, testing, shutdown.
- [Schedules and flows](docs/reference/schedules-and-flows.md): cron and interval schedules, durable schedules for `@arki/schedule`, flows.
- [Outbox](docs/reference/outbox.md): jobs that commit with your transaction.
- [Dot](docs/reference/dot.md): `queue()`, `queueWorker()` and `jobs()`.
- [Builder API and job identity](docs/reference/api.md): the builder surface and how job keys work.
- [Upgrading queue outcomes](docs/upgrades/0.1.0-to-0.2.0.md)
- [Runtime support](docs/runtimes.md)
- [Agent guide](docs/agent-guide.md) and [llms.txt](llms.txt) for coding agents.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).
