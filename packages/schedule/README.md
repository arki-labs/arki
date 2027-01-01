# @arki/schedule

> Typed schedules that run a handler on a cron pattern or an interval.

`@arki/schedule` runs a function at set times. A schedule is a name, a `cron` pattern or an `every` interval, and a handler. Use it for nightly jobs and timers, in your own process, or on a queue that catches up after downtime.

There are two kinds: in process (the default) and durable (`durable: true`, kept in Redis through `@arki/queue`). To run on several servers, add a `lock` so one replica runs each tick.

## Install

```sh
bun add @arki/schedule @arki/failure
# or
npm install @arki/schedule @arki/failure
```

`@arki/failure` gives you `orThrow`. `@arki/dot` is optional, for `@arki/schedule/dot`. `@orpc/contract` and `@orpc/server` are optional, for `@arki/schedule/orpc`. Durable schedules need `@arki/queue` and Redis. A `lock` takes an `@arki/lock` lease store: `pgLease` on Postgres, `sqliteLease` on SQLite, `redisStore` on Redis.

## Quick start

```ts run expect
import { orThrow } from '@arki/failure';
import { defineSchedule } from '@arki/schedule';
import { createScheduleRuntime } from '@arki/schedule/runtime';

const doughProof = defineSchedule({
  name: 'nightly-dough-proof',
  cron: '0 4 * * *', // runs at 04:00, while the dough rises and everyone sleeps
  handler: async () => ({ rows: 3 }),
});

const runtime = createScheduleRuntime({ schedules: [doughProof] });
orThrow(await runtime.start()); // arms the timer for 04:00

const result = await runtime.trigger('nightly-dough-proof'); // run it now
if (result.status === 'ran') console.log(`ran: ${result.value.rows} rows`);

await runtime.stop();
```

```text
ran: 3 rows
```

## When not to use this

- You need a job queue with retries, priorities and flows. Use `@arki/queue`. A schedule only decides when something starts.
- You need an exact catch-up of every missed tick. Many missed ticks become one run, even when durable.
- You need exactly-once effects. Durable delivery is at least once.
- You run a single request and exit, such as a function on an edge platform. A schedule needs a process that stays up, or a host that calls `trigger`.

Use an in-process schedule for light work in a process that stays up. Use a queue when the work needs retries or must survive a restart.

## Runtime support

Node 22.12 or newer, Bun and Deno. The package ships compiled JavaScript. The full table is in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

1. **Run on a pattern.** The quick start: `cron: '0 4 * * *'`.
2. **Run every so often.** Use `every: '1h'` (units `s`, `m`, `h`). See the example under Failure behaviour, which also skips overlapping runs with `overlap: 'skip'`.
3. **Run on several servers.** Add a `lock` from `@arki/lock`, so one replica runs each tick. See [Schedules in a Dot app](./docs/reference/dot.md).

## Steps and arounds

`with: [...]` lists plain functions that run before the handler, in order. A step reads the context and returns keys to add, or a failure to refuse the run. An around wraps everything after it.

```ts
import { defineFailure } from '@arki/failure';
import { defineSchedule } from '@arki/schedule';

const Paused = defineFailure('billing.paused', { status: 409, message: 'billing is paused' });

const unlessPaused = (_ctx: object) => (process.env.BILLING_PAUSED === 'true' ? Paused() : { billing: 'on' as const });
let lastRunMs = 0;
const timed = async <T>(_ctx: object, next: () => Promise<T>) => {
  const started = Date.now();
  try {
    return await next();
  } finally {
    lastRunMs = Date.now() - started; // a refusal is timed too: it resolves, it does not throw
  }
};

export const invoice = defineSchedule({
  name: 'invoice',
  every: '1h',
  with: [unlessPaused, timed],
  handler: async ctx => ({ billing: ctx.billing }),
});
```

- **A refusal makes the run `refused`,** with that failure, as if the handler had returned it. The handler does not run.
- **A step and an around are told apart by `fn.length >= 2`.** An around declares `next` as a plain second parameter. Do not give it a default value or a rest parameter, or it runs as a step.
- **Order matters.** Each element sees the keys added before it.

The full model is in [Run results and observation](./docs/reference/results.md).

## Failure behaviour

A run never throws to the timer. It reports a `ScheduleRunResult` with one status. A wrong declaration throws a `ScheduleError`, at definition, boot or `start()`, never inside a tick. Never match on the message.

| Where | Code or status | When | What you do |
| --- | --- | --- | --- |
| Run result | `ran` | The handler succeeded. `value` excludes declared failures. | Use `value`. |
| Run result | `refused` | The handler returned a declared failure. `failure` keeps its type and data. | Handle the failure. |
| Run result | `handler-failed` | The handler threw. `cause` is an `UnexpectedDefect`. | Fix the handler. The next tick runs as planned. |
| Run result | `skipped-overlap` | `overlap: 'skip'` and a run of the same schedule is active in this process. | Nothing. Make the run shorter if this repeats. |
| Run result | `skipped-lock` | Another replica holds the lock for this tick. | Nothing. This is normal. |
| Run result | `lock-failed` | The lock provider failed. `cause` is `ScheduleLockFailed` or `UnexpectedDefect`. | Check the lock store. |
| Run result | `unavailable` | The runtime is stopped. Nothing ran. | Start it. |
| Declaration (thrown) | `ARKI_SCHEDULE_E001` | The name, timing or setup is invalid (for example a durable name with `:`, or `every` of `0s`). | Fix the name or timing the message names. |
| Declaration (thrown) | `ARKI_SCHEDULE_E002` | Two schedules share a name in one plugin. | Give each a unique name. |
| Declaration (thrown) | `ARKI_SCHEDULE_E005` | A durable schedule has no durable backend. | Mount `durableScheduler` from `@arki/queue/dot`, or remove `durable: true`. |
| Declaration (thrown) | `ARKI_SCHEDULE_E006` | A schedule owned by a feature has `durable: true`. | Remove `durable: true`, or declare a driver-context durable schedule. |
| Declaration (thrown) | `ARKI_SCHEDULE_E007` | Durable schedules with `clock: 'host'`. | Use the scheduler clock, or drop the durable declarations. |
| Declaration (thrown) | `ARKI_SCHEDULE_E008` | A schedule is not served by any scheduler. | Compose the same features with a scheduler that serves them. |
| Declaration (thrown) | `ARKI_SCHEDULE_E009` | A schedule uses `lock` but the app has no locks service. | Provide the locks service from `@arki/lock/dot`. |

`ARKI_SCHEDULE_E003` and `E004` are retired and no longer emitted. The status table is checked by the example in [Run schedules](./docs/recipes/run-schedules.md):

```ts from="examples/run-schedules.ts#run"
import { orThrow } from '@arki/failure';
import { defineSchedule } from '@arki/schedule';
import { createScheduleRuntime } from '@arki/schedule/runtime';

const doughProof = defineSchedule({
  name: 'nightly-dough-proof',
  every: '1h',
  overlap: 'skip',
  handler: async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
    return { rows: 3 };
  },
});

const runtime = createScheduleRuntime({ schedules: [doughProof] });
orThrow(await runtime.start()); // arms the timer: the first tick is an hour away

// Run it now, as a test or an admin button would.
const first = runtime.trigger('nightly-dough-proof');
const second = runtime.trigger('nightly-dough-proof'); // the first run is still active in this process

for (const result of await Promise.all([first, second])) {
  console.log(result.status === 'ran' ? `ran: ${result.value.rows} rows` : result.status);
}

await runtime.stop();
```

## Observability

Spans (OpenTelemetry API only, tracer `@arki/schedule`; nothing is exported until the app configures an SDK):

| Span           | When                                                                                     | Attributes                                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schedule.run` | each scheduling attempt: a timer fire, a durable fire or `trigger(name)`, skips included | `schedule.name`, `schedule.outcome` (`ran`, `refused`, `skipped-overlap`, `skipped-lock`, `handler-failed`, `lock-failed`, `unavailable`), `failure.code` on a refusal or failure |

Only a fault (status 500 or higher, such as a handler defect) sets error status; an expected refusal leaves it unset. A tick the runtime fires itself (an `every` timer, a cron tick or a durable fire) starts a new trace, so it never joins the trace that started the app. `trigger(name)` nests under the caller's span. In a Dot app, the usecase a schedule handler calls nests under `schedule.run`. Handler payloads, lock keys and private causes are never recorded.

Metrics: `schedule.run.duration` (histogram, ms; `schedule.outcome`). The runtime's `handlerFailures`, `lockContention`, `lockFailures` and `lockLost` are plain counters on the runtime object, not OpenTelemetry metrics.

Not instrumented: the lock calls — `@arki/lock` spans them (`lock.*`). Declarations and cron parsing are pure computation.

Debug logs use the `arki:schedule` category. Show them with `DEBUG=arki:schedule`.

## Limits

- **An in-process schedule skips ticks missed while the app is down.** Boundary: a `0 6 * * *` schedule in an app that restarts from 05:55 to 06:05 does not run that day.
- **Many missed durable ticks become one run.** A durable schedule keeps one pending tick. When a worker returns, it runs once, then the next tick is set from now.
- **Several replicas run the same in-process tick** unless the schedule has a `lock`. `dot explain` prints `NO LOCK — runs on every replica`.
- **Durable delivery is at least once.** A stalled worker can cause redelivery. Use an idempotency key for external effects.
- **A durable name cannot contain `:`.** BullMQ forbids it in a queue name. A literal name with `:` and `durable: true` does not compile. A plain `string` name is checked when defined: `defineSchedule` throws `ARKI_SCHEDULE_E001`.
- **A run that outlasts its interval can overlap the next tick on another replica,** because the next tick is queued when the current one starts. `overlap: 'skip'` covers one process only.
- **`every` takes `s`, `m` or `h`.** `'0s'` and other zero or malformed intervals throw `ARKI_SCHEDULE_E001`.
- **A renamed or removed durable schedule leaves its old scheduler in Redis** with one pending job and no worker. Remove it with `removeJobScheduler`.
- **No retries.** A handler that throws is `handler-failed` for that tick. The next tick runs as planned.

## Public imports

| Import | What it holds |
| --- | --- |
| `@arki/schedule` | `defineSchedule`, `initSchedule` (when you need a typed context), the error classes and the types. |
| `@arki/schedule/runtime` | `createScheduleRuntime`, for a process that does not boot through Dot. |
| `@arki/schedule/dot` | The adapters for `@arki/dot`. |
| `@arki/schedule/projection` | Builds a schedule topology document from an app manifest. |
| `@arki/schedule/orpc` | Cron routes over oRPC. |

`llms.txt` lists every export per entry point.

## Documentation

- [Run schedules](docs/recipes/run-schedules.md): define a schedule, run it now, see overlap skipped.
- [Schedules in a Dot app](docs/reference/dot.md): `schedules()`, `schedule()`, locks, the host clock, the `scheduler` service, oRPC cron routes.
- [In-process and durable schedules](docs/reference/durable.md): the two kinds, the bare runtime, missed ticks, overlap.
- [Run results and observation](docs/reference/results.md): statuses, typed outcomes, telemetry.
- [Upgrading schedule outcomes](docs/upgrades/0.0.1-to-0.1.0.md)
- [Agent guide](docs/agent-guide.md) and [llms.txt](llms.txt) for coding agents.
- [Runtime support](./docs/runtimes.md)

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).
