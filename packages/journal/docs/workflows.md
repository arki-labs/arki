# Workflows

Durable multi-step runs: steps, waits, undo and operators.

Contents:

  - [Tasks](#tasks)
  - [Define a workflow](#define-a-workflow)
  - [Compose](#compose)
  - [Start, signal, cancel, read](#start-signal-cancel-read)
  - [Failure and compensation](#failure-and-compensation)
  - [Idempotency](#idempotency)
  - [Versions](#versions)
  - [Operators](#operators)
  - [Wait for an event](#wait-for-an-event)
  - [Stop a loop with `limits.transitions`](#stop-a-loop-with-limitstransitions)
  - [Start on an event](#start-on-an-event)


A workflow is a list of steps that runs to the end even when the process dies. Each step runs as a job in `journal_jobs`. When a step finishes, its result is saved (a checkpoint) and the next step is scheduled, in one transaction. A run can wait for a signal from outside, or sleep, for hours or days. When it cannot finish, it undoes the steps it did, newest first (compensation). The run is a journal entity (`workflow.run`), so every move is an event in `journal_events`.

**When to use one.** The work must survive a restart, or it waits for hours or days: use a journal workflow. A loop of steps inside one request or one job: use `createFlow` from `@arki/ai`. `createFlow` runs in memory and is not durable. It stays that way on purpose.

The [agent guide](agent-guide.md#workflows) has the rules, the error codes and the traps.

### Tasks

Most durable work is one unit: send the email, summarize the document, call the API. `j.task(name, options, run)` is that case. It is a workflow of one step named `run`: it builds `j.workflow(name, options).step('run', run, { retry, timeout, undo, key }).finish()`. So a task is a workflow definition in every way: `compose`, `start`, `startBatch`, `signal`, `cancel`, `read`, `child`, `map`, versions, concurrency, retention, `startOn`, the run fields and Foreman all work the same. `options` are the workflow's options (`version`, `input`, `output?`, `deadline?`, `concurrency?`, `retention?`, `limits?`, `needs?`, `startOn?`, `onDeadStep?`) plus the step's `retry?`, `timeout?`, `undo?` and `key?`. `run` gets the step context. The output is what `run` returns; with an `output` schema, `run` must return that schema's output, or the call does not compile. Use `j.workflow` when the work has more than one step, waits for a signal or sleeps.

```ts run
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const summarize = j.task(
  'docs.summarize',
  {
    version: 1,
    input: z.object({ docId: z.string() }),
    output: z.object({ summary: z.string() }),
    // The step's own options sit next to the workflow's.
    timeout: '10m',
  },
  async ({ input }) => ({ summary: `summary of ${input.docId}` }),
);

const journal = j.compose({ workflows: [summarize], workflowMeta: { actorId: 'system:workflow' } });
const { db, client } = await openJournalDb(tables);

const started = orThrow(await journal.run(db, summarize.start, { input: { docId: 'doc_1' } }, { actorId: 'usr_ada' }));
await journal.drain(db);
const done = orThrow(await summarize.read(db, started.runId));
// `output` is typed by the task's `output` schema.
if (done?.run.output?.summary !== 'summary of doc_1') throw new Error('the task completes with its output');
await client.close();
```

### Define a workflow

`j.workflow(name, { version, input, output?, needs? })` starts a definition. Each node adds one result, and the types follow: in a later step, `results.hold` has the type the `hold` step returned. `.finish()` ends the definition. The example is one file that runs: it defines a refund, runs it on an in-memory database, and checks what happened.

```ts run
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal, need } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

/** The payment provider, as the workflow sees it. */
type Payments = {
  hold(paymentId: string, amount: number): Promise<{ holdId: string }>;
  release(holdId: string): Promise<void>;
  refund(paymentId: string, amount: number, idempotencyKey: string): Promise<{ refundId: string }>;
};

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const Settled = z.object({ settledAt: z.iso.datetime() });

export const refund = j
  .workflow('payments.refund', {
    version: 1,
    input: z.object({ paymentId: z.string(), amount: z.int().positive() }),
    output: z.object({ refundId: z.string(), settledAt: z.string() }),
    needs: { payments: need<Payments>() },
  })
  // `undo` runs when the run compensates. `result` is what this step returned.
  .step('hold', ({ input, payments }) => payments.hold(input.paymentId, input.amount), {
    undo: ({ result, payments }) => payments.release(result.holdId),
  })
  // `key` is the same on every try of this step: the provider dedupes on it. `output` checks the stored result, so
  // `def.read` types it and an operator can supply it by hand (`resolveStep`).
  .step('payBack', ({ input, key, payments }) => payments.refund(input.paymentId, input.amount, key), {
    output: z.object({ refundId: z.string() }),
  })
  // The run parks here until the provider's webhook sends the signal.
  .waitFor('settled', { signal: 'provider.refund.settled', schema: Settled, timeout: '3d' })
  .finish(({ results }) => ({ refundId: results.payBack.refundId, settledAt: results.settled.settledAt }));
```

The other nodes:

- `.step(name, fn, options?)`. `fn` gets the context: `input`, `results`, `key`, `attempt`, `runId`, `signal` (an `AbortSignal` for a lost lease or a timeout), `db`, `run` (runs a command), `accept`, `metadata` and `tags` (change the run's fields, below), and the needs by name. `run(command, input)` may leave the meta out: the command then records the `workflowMeta` the app gave `compose`. A meta passed as the third argument is used as given. Options: `undo`, `output` (a schema for the stored result), `key` (your own idempotency key), `retry` (a `Backoff`), `timeout`, `when` and `next`.
- `when: ctx => boolean` skips the step when it returns false. Its result is then `null`, and its type says so (`R | null`).
- `next: 'node'` or `next: ({ result }) => 'node' | 'next'` jumps back to an earlier node, so a loop is a step with `next`. A name later in the list does not compile.
- `.command(name, command, ({ input, results }) => commandInput, options?)` runs one command exactly once. See [Command nodes](parallel-branches.md#command-nodes).
- `.waitFor(name, { signal, schema, timeout?, onTimeout?, when? })` parks the run until `def.signal(name)` delivers the signal. The result is the payload, typed by `schema`. With `onTimeout: 'continue'` a timeout goes on with `null`; the default `'fail'` fails the node. `when` works as on a step: when it returns false the run does not park, the result is `null`, and the type says so (`payload | null`).
- `.waitFor(name, { on, timeout | until, onTimeout?, when? })` parks the run until one of the app's own events is recorded. See [Wait for an event](#wait-for-an-event).
- `.sleep(name, '24h')` or `.sleep(name, ctx => date)` parks the run until that time. `.sleep(name, until, { next })` loops back as a step's `next` does: an earlier node, `'next'`, or a function of `{ runId, input, results }` that picks one.
- `.child(name, def, { input })` starts another workflow and waits for it. The result is the child's output.
- `.map(name, def, { items, input, wait?, concurrency? })` starts one child per item. The result is the outputs in item order. With `wait: 'any'` the first child to finish wins, and the others are cancelled.
- `.parallel(name, { [branch]: b => b.step(...).finish() }, { wait: 'all' | 'any' })` runs branches side by side. See [Parallel branches](parallel-branches.md#parallel-branches).
- `.finish(fn?)` works out the output. Without `fn` the output is the last node's result. With an `output` schema, `fn` must return that schema's output, or it does not compile.

```ts continue
const inStock = (orderId: string) => orderId.startsWith('ord_'); // a stand-in for a real stock check

const shipParcel = j
  .workflow('orders.ship-parcel', { version: 1, input: z.object({ parcelId: z.string() }) })
  .step('label', ({ input }) => ({ tracking: `trk_${input.parcelId}` }))
  .finish(); // the output is the last result: { tracking }

export const fulfil = j
  .workflow('orders.fulfil', {
    version: 1,
    input: z.object({ orderId: z.string(), parcels: z.array(z.string()).min(1), gift: z.boolean() }),
  })
  .step('wrap', ({ input }) => ({ paper: 'red', orderId: input.orderId }), { when: ({ input }) => input.gift })
  .sleep('pause', '5m')
  // Not ready yet: back to `pause`, then check again. Each visit gets a new key.
  .step('stock', ({ input }) => ({ ready: inStock(input.orderId) }), {
    next: ({ result }) => (result.ready ? 'next' : 'pause'),
  })
  .map('ship', shipParcel, { items: ({ input }) => input.parcels, input: (_ctx, parcelId) => ({ parcelId }) })
  .child('first', shipParcel, { input: ({ input }) => ({ parcelId: input.parcels[0] ?? input.orderId }) })
  .finish(({ results }) => ({
    wrapped: results.wrap !== null, // `wrap` is `{ paper, orderId } | null`
    tracking: results.ship.map(parcel => parcel.tracking), // `ship` is `{ tracking }[]`
  }));
```

### Compose

Pass the definitions to `compose`, with `workflowMeta`, the meta the runner records on its own checkpoints and on each command a body runs without a meta. The library never invents an actor: the app chose this one. List every workflow a `child` or `map` node starts too. The steps' needs come from `services`, like an effect's. Composing adds three effects (`workflow.step`, `workflow.timer`, `workflow.limitTimer`), one more per workflow with a `startOn` (`workflow.start:<name>`, see [Start on an event](#start-on-an-event)), one more per entity a wait watches (`workflow.wake:<entity kind>`, see [Wait for an event](#wait-for-an-event)), and one projection (the `workflow_steps` table).

```ts continue
const released: string[] = [];
const payments: Payments = {
  hold: async paymentId => ({ holdId: `hold_${paymentId}` }),
  release: async holdId => void released.push(holdId),
  refund: async (paymentId, _amount, idempotencyKey) => ({ refundId: `re_${paymentId}_${idempotencyKey.length}` }),
};

export const journal = j.compose({
  workflows: [refund],
  workflowMeta: { actorId: 'system:workflow' },
  services: { payments },
});
```

- Compose workflows once per `initJournal()`. A second compose with workflows on the same `j` throws `BAD_DEFINITION`. A new process (a deploy, a restart) runs `initJournal()` again, so it composes again. In a Dot app, disposing the app frees its workflows, so the next app on the same `j` composes again: a dev server that boots a new app after a hot update keeps working.
- A missing service is a compile error, as for an effect, and `compose` throws `BAD_DEFINITION` naming the workflow and the need. In Dot the feature's `needs` make it a compile error.

### Start, signal, cancel, read

A finished definition has three commands and one read. The commands run through `journal.run`, `journal.bind`, `context.run` or `ctx.run`, like any command.

- `def.start` takes `{ input, id?, scope?, tags?, metadata?, delay?, ttl?, maxAttempts?, timeout?, priority? }` and returns `{ runId }`. The default id is `wfr_<random>`. Give your own id to make the start idempotent: the same id and input return the same run, and another input or another `scope` is a `CommandConflict`.
- The run fields describe the run, not its work. `scope` is the key of the tenant or owner the run belongs to (1 to 256 characters). `tags` are up to 10 labels of 1 to 128 characters, to find runs by. `metadata` is a JSON object of at most 256 KiB (default `{}`). A field outside these limits is refused (`InvalidInput`; metadata that is too large is `CommandInvalid`), and no run starts. The limits are `RUN_FIELD_LIMITS`. A child run (`child`, `map`) takes its parent's `scope` and no tags or metadata. Each run stores `rootId`: null for a run with no parent, else the id of the top run of its tree. The readers return all four fields; a run in a list leaves out `metadata`.
- `delay` and `ttl` time the start. `delay` is an age (seconds, or `'5m'`, `'2h'`, `'1d'`) or a `Date`: the first node is due that much later (a time in the past is now). The run is stored at once in state `running`, holds its concurrency slot, and the readers show `delayedUntil` (the planned start while it is ahead and the first node has not started; else `null`). The deadline counts from the planned start. `ttl` is an age longer than 0: when a worker picks up the first node's first try after `ttl` has passed since the run was due, the body does not run and the run ends in the state `expired` (event `RunExpired`, the node skipped with cause `expired`). An expired run frees its concurrency slot. A run whose first node has started never expires. A bad value is `InvalidInput` and starts nothing. A child run takes no delay and no ttl. `journal.workflows.reschedule` (§ Operators) moves a start that has not happened yet.
- `maxAttempts`, `timeout` and `priority` override how this run's steps run, for the run's whole life (`RunOverrides`). A step's retry and timeout are code, so a run can only narrow them. `maxAttempts` (a whole number, 1 to `RUN_OVERRIDE_LIMITS.maxAttempts`, 100) caps the tries of every step: the step's `retry` (or the default) still picks the wait and which errors retry, but a step that reached `maxAttempts` tries is dead, and the run follows `onDeadStep`. `timeout` is an age longer than 0 (at most `RUN_OVERRIDE_LIMITS.timeoutMs`, about 24 days): each step and undo attempt is aborted after it, or after the step's own `timeout` when that is shorter. `priority` is an integer within 32 bits, the scale of an effect's `priority` (§ When a job runs): the run's step and timer jobs, retries included, are claimed in that order among due jobs (default 0, higher first). A bad value is `InvalidInput` and starts nothing. A child run takes none of them: it runs as its definition says. The run stores them as `maxAttempts`, `stepTimeoutMs` and `priority` (null when not given), and the readers return them.
- A step or an undo changes its run's metadata and tags with `ctx.metadata` and `ctx.tags`: `set(patch)` merges a JSON object into the top level, `increment(key, by = 1)` adds to a number (a missing key counts as 0), `append(key, value)` pushes onto an array (a missing key starts one), `remove(key)` drops a key, and `tags.add(...tags)` adds the tags the run does not have yet. Each call is its own command and one event on the run (`MetadataChanged` with the `change`, or `RunTagged` with the new tags; a call that adds no tag writes none). It commits at once, not with the step's checkpoint, so a reader sees the progress while the step still runs, under the attempt's fence: an attempt that has ended writes nothing. A call never rejects, so it may be left un-awaited (`void ctx.metadata.increment('done')`). It returns `{ metadata }` or `{ tags }` after the change, or a refusal: `CommandConflict` once the run has finished, `CommandInvalid` for a value of the wrong type (`increment` on a non-number, `append` on a non-array), metadata over 256 KiB after the change, or more than 10 tags. A database failure or a lost fence is returned as a failure too. None of these fail the step, even when they arrive after it settled, and none needs `accept`. A retried attempt runs its calls again: `set` and `remove` end with the same metadata, `increment` and `append` apply once more per attempt. Changes are allowed while the run is running, parked or compensating. `journal.workflows.setMetadata` and `addTags` (§ Operators) make the same changes from outside a run.
- `def.startBatch` takes `{ items, batchId? }` and starts many runs of one workflow in one transaction. Each item is what `def.start` takes, and there are 1 to `BATCH_LIMIT` (1000) items. It returns `{ batchId, runs }`: `runs[i]` is item i's outcome, `{ runId }` or its refusal (`WorkflowBusy`, `CommandConflict`, `CommandInvalid`). Each item runs in its own savepoint, so a refused item rolls back only itself and the others start. An item that does not fit the start schema, or a wrong number of items, is a caller bug: the whole batch is `InvalidInput` and nothing starts. The default batch id is `wfb_<random>`; every run stores it in `batchId`. `journal.workflows.batch(db, batchId)` counts its runs by state, and `runs(db, { batchId })` lists them (§ Operators).
- `def.signal(name)` takes `{ runId, deliveryId, payload }`. `name` must be a signal one of the `waitFor` nodes declares. `deliveryId` is the sender's own id, such as the webhook event id. It returns a `status`: `woke` (the run moved on), `kept` (stored; the run takes it when it reaches the wait), `duplicate` (this `deliveryId` was seen) or `finished` (the run is over, so it was dropped) or `no-run` (no run of this workflow has that id, or the id belongs to another workflow; nothing is stored). `no-run` is a status, not a failure, so a webhook for a missing run is answered 200 and the provider stops resending. The operator verb `journal.workflows.signal` names a specific run and still refuses an unknown one.
- `def.cancel` takes `{ runId, reason }`. It returns `{ state: 'compensating' }` while the run undoes its steps, or `{ state: 'cancelled' }` when there was nothing to undo.
- `def.read(db, runId)` reads the run back, typed. It checks the input, the output and each result that has a schema (a step `output`, a `waitFor` schema, the events of an event wait, a command's `output`, a sleep's `null`, and a child or `map` whose workflow declares an `output`; a `map` that waits for all checks every item). A result without a schema is `unknown`, and so is a child chosen by a function. A stored value that no longer fits its schema returns the failure `WorkflowReadMismatch` (code `journal.workflow_read_mismatch`). Another workflow's run, or an unknown id, gives `undefined`.

```ts continue
const { db, client } = await openJournalDb(tables); // in an app: the root database
const customer = { actorId: 'usr_ada' };

const started = orThrow(
  await journal.run(db, refund.start, { id: 'refund:ord_1', input: { paymentId: 'pay_1', amount: 500 } }, customer),
);
// In an app `journal.worker(db)` runs the jobs. Here `drain` runs what is due.
await journal.drain(db); // hold
await journal.drain(db); // payBack, then the run parks on `settled`

const delivered = orThrow(
  await journal.run(
    db,
    refund.signal('provider.refund.settled'),
    { runId: started.runId, deliveryId: 'evt_1', payload: { settledAt: '2026-10-21T10:00:00Z' } },
    { actorId: 'webhook:provider' },
  ),
);
if (delivered.status !== 'woke') throw new Error('the signal wakes the parked run');
await journal.drain(db);

const done = orThrow(await refund.read(db, started.runId));
if (done?.run.state !== 'completed') throw new Error('the run completes');
// `output` is typed by the workflow's `output` schema, and `results.payBack` by the step's.
if (done.run.output?.settledAt !== '2026-10-21T10:00:00Z') throw new Error('the output holds the settle time');
if (done.run.results.payBack?.refundId === undefined) throw new Error('the checked step result is there');
```

### Failure and compensation

A step that throws is tried again with its `retry` backoff, or else the effects' default: 8 tries, from 1 s up to 5 minutes. Its error records the throw as `UnexpectedDefect`, but the `while` gets the error the body threw, as is: `retry: backoff.exponential({ base: 1000 }).upTo(7).while(reason => reason instanceof TransientError)`. A step that returns a failure from `@arki/failure` is dead at once, unless that `while` accepts the failure. A dead step, or a `waitFor` that timed out with `'fail'`, follows the workflow's `onDeadStep`:

- `'wait'` (the default): the run stays where it is, marked `stuck`, until an operator retries the step, gives its result, or cancels the run.
- `'compensate'`: the run undoes its steps at once and ends `failed`.

Compensation runs the `undo` of each finished step, newest first. A step without `undo` is skipped and listed in `residual`: its work stays done. A child is compensated as a whole run, unless the `child` node has its own `undo`. A `deadline` on the workflow fails a run that has not finished in time, and compensates it.

A cancel stops the run and compensates it the same way, then the run ends `cancelled`. A step that is running finishes first. A step that never started does not run. A wait or sleep the run was parked on is dropped, and a dropped node has no result. Children are cancelled too, unless the `child` node says `onCancel: 'detach'`.

```ts continue
const second = orThrow(await journal.run(db, refund.start, { input: { paymentId: 'pay_2', amount: 300 } }, customer));
await journal.drain(db);
await journal.drain(db); // parked on `settled`

const cancel = orThrow(
  await journal.run(db, refund.cancel, { runId: second.runId, reason: 'customer withdrew' }, customer),
);
if (cancel.state !== 'compensating') throw new Error('hold is undone first');
await journal.drain(db);

const cancelled = orThrow(await refund.read(db, second.runId));
if (cancelled?.run.state !== 'cancelled') throw new Error('the run ends cancelled');
if (released.join() !== 'hold_pay_2') throw new Error('hold is released');
if (cancelled.residual.join() !== 'payBack') throw new Error('payBack has no undo: the refund stays done');
```

### Idempotency

A step can run twice. The worker can die after the provider answered and before the checkpoint committed. Then another worker runs the step again. The journal does not hide this: the step body owns it. Two ways:

- Give the provider an idempotency key. `ctx.key` is the same on every try of one visit of the step, so the provider answers the second call with the first result.
- Look up, then act. Check whether the work is already done (a row, a provider lookup), and do it only when it is not.

A worker whose lease ran out cannot commit a checkpoint: the journal refuses it with `LEASE_LOST`, and nothing is written.

### Versions

A run keeps the version it started with, to the end. To change a workflow's steps, add a new definition with the same name and a higher `version`, and register both: `compose({ workflows: [refundV1, refundV2] })`. New runs start the highest version. Older versions only finish the runs they have. Remove the old one when `journal.workflows.counts(db)` shows none of its runs are left.

A run whose version is no longer registered, or whose definition has other nodes than it started with, is stranded. The runner leaves it alone; it never runs the wrong step. `journal.workflows.stranded(db)` lists them, with the reason (`WORKFLOW_UNKNOWN` or `WORKFLOW_SHAPE_CHANGED`). Put the old code back and `retryStep` resumes the run.

### Operators

`journal.workflows` reads runs and moves them by hand. A run's `state` (`RunState`) is one of `queued` (waiting for a slot, `onBusy: 'queue'`), `running`, `parked`, `compensating`, `completed`, `failed`, `cancelled` or `expired`. `runs` filters by it, and `counts` and `batch` count by it.

| Call                                                       | What it does                                                                                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `runs(db, { state?, name?, version?, parentId?, stuck?, tag?, scope?, rootId?, batchId?, from?, to?, limit?, after? })` | `{ runs, next }`: runs, newest first. Pass `next` as `after` for the next page. It is `null` on the last page. `tag` keeps runs that have that tag; `rootId` keeps the runs below that top run; `batchId` keeps the runs of one `startBatch`; `from` and `to` are `Date`s on the start time (`from` included, `to` not). |
| `batch(db, batchId)`                                       | `{ batchId, total, states, runIds, more }`: how many runs of the batch are in each state (`states.completed`, ...), and their ids, oldest first. `runIds` holds at most `BATCH_LIMIT` (1000) ids; `more` says there are more (several `startBatch` calls gave the same `batchId`): page them with `runs(db, { batchId })`. An unknown batch has `total: 0`. |
| `run(db, id)`                                              | One run with its steps, children, `residual` and unconsumed signals. Untyped: `def.read` is the typed form.                                 |
| `counts(db)`                                               | How many runs per name, version and state.                                                                                                  |
| `stranded(db)`                                             | Unfinished runs whose code is missing or changed.                                                                                           |
| `history(db, id)`                                          | The run's events, oldest first.                                                                                                             |
| `retryStep(db, { runId, path, phase }, op)`                | Runs a dead step again, with the same key. A dead child or map node restarts its failed children. A stranded run retries all its dead jobs. |
| `resolveStep(db, { runId, path, result }, op)`             | Gives the result of a dead `do` step by hand, checked by its `output` schema. The run goes on. Needs a step with `output`.                  |
| `checkResult(db, { runId, path, result })`                 | Says whether `resolveStep` would take `result`. Writes nothing.                                                                             |
| `skipUndo(db, { runId, path }, op)`                        | Gives up a failed undo. `op.reason` is required. The path joins `residual` and compensation goes on.                                        |
| `signal(db, { runId, name, deliveryId, payload }, op)`     | Delivers a signal from JSON, checked by the run's own version.                                                                              |
| `cancel(db, { runId, reason }, op)`                        | Cancels a run of any workflow. A queued run ends `cancelled` at once: nothing ran, so nothing is undone.                                    |
| `setMetadata(db, { runId, change }, op)`                   | Changes the metadata of an unfinished run, like `ctx.metadata`. `change` is `{ kind: 'set', patch }`, `{ kind: 'increment', key, by }`, `{ kind: 'append', key, value }` or `{ kind: 'remove', key }`. Returns `{ metadata }`. |
| `addTags(db, { runId, tags }, op)`                         | Adds tags to an unfinished run, like `ctx.tags.add`. Returns `{ tags }`.                                                                    |
| `replay(db, { runId, overrides? }, op)`                    | Starts a new run of the run's workflow at the newest registered version, under a new id, with the old run's input, `scope`, `tags` and `metadata`; `overrides` replaces any of them and may add `delay` and `ttl`. The old run's `maxAttempts`, `timeout` and `priority` are kept too, unless `overrides` gives others. Works for a finished or an unfinished run. The new run's `replayOf` is the old id and its `RunStarted` carries the operator; the old run is unchanged. Its children are not copied: the new run starts its own. It is a start: the input is checked by the newest input schema (`InvalidInput` when it no longer fits), and the concurrency gate applies (`WorkflowBusy`; with `onBusy: 'join'`, the running run's id). Returns `{ runId }`. `CommandNotFound` for no such run. |
| `reschedule(db, { runId, delay } \| { runId, at }, op)`     | Moves the start of a run whose first node has not started: the first node is due at the new time (`delay` from now, or `at`; a past time is now), and `ttl` and the deadline count from it. One `RunRescheduled` event. Returns `{ startAt }` (ISO). A queued run moves too: it stays queued, and its first node is due at the new time once it is promoted. `CommandConflict` once the first node has started, `CommandNotFound` for no such run. |

`op` is `{ actor, reason?, executionId? }`, as for the job verbs. The run's events record it. A step or timer job belongs to its run: the raw job verbs (`journal.retry`, `discard`, `cancel`) refuse it with `JOB_MANAGED`.

`journal.limits` reads and changes the limits of `concurrency` (§ Concurrency and limits). A name is a `j.limit` name or `workflow/<workflow name>`. An unknown name is `CommandNotFound`. Each verb records `op` on its event and returns the limit after it.

| Call | What it does |
| --- | --- |
| `list(db)` | Every limit the registered workflows hold, by name. Each one: `workflows` (the ones that hold it), `code` (the values in code), `override` (an operator's `total` and `perKey`), `keys` (key overrides that have not expired, each `{ key, perKey, until }`), `effective` (what a start is checked against), `paused`, `running` (the unfinished runs that hold a slot now) and `queued` (the queued runs that wait for one). |
| `get(db, name)` | One limit, as `list` shows it. |
| `override(db, { name, total?, perKey? }, op)` | Replaces the code's `total` or `perKey` until `reset`; at least one, each 0 or more. `CommandInvalid` for a workflow without `concurrency`, or a `perKey` where no start has a key. |
| `override(db, { name, key, perKey, ttl? }, op)` | Sets the `perKey` of one key until `ttl` runs out (default `'7d'`, at most `'30d'`). A `ttl` past 30 days is `InvalidInput`. |
| `reset(db, { name, key? }, op)` | Back to the code values: of one key, or without `key` all the overrides of the limit. The pause stays. |
| `pause(db, { name }, op)` | Admits no new run that holds the limit. Running runs finish. |
| `resume(db, { name }, op)` | Admits runs again. |

```ts continue
// One row per name, version and state: here `payments.refund` v1 has one `completed` and one `cancelled` run.
const counts = await journal.workflows.counts(db);
if (counts.length !== 2) throw new Error('one completed run and one cancelled run');

// A page of runs, newest first, and the cursor of the next page (`null` on the last one).
const { runs, next } = await journal.workflows.runs(db, { name: 'payments.refund', limit: 1 });
if (runs.length !== 1 || next === null) throw new Error('two runs: one on this page, one on the next');

// RunStarted, NodeScheduled, NodeCompleted, ..., Parked, CancelRequested, CompensationStarted, ..., RunCancelled
const { events } = await journal.workflows.history(db, second.runId);
if (events.at(-1)?.type !== 'RunCancelled') throw new Error('the history ends with the cancel');
await client.close();
```

`journalWorkflowsModule({ journal, db, meta, payload? })` from `@arki/journal/foreman` puts the same reads and verbs in Foreman, with previews and approvals. `meta(permit)` gives the meta of the commands it runs; its `actorId` is written on the run's or limit's events. Each verb has its own permission, so an operator who may tag runs may not replay them or pause a limit:

| Id                                                                                                                                         | Kind   | Permission            | Risk   |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------ | --------------------- | ------ |
| `workflow.runs`, `workflow.run`, `workflow.counts`, `workflow.stranded`, `workflow.history`, `workflow.limits.list`, `workflow.limits.get` | read   | `workflow:read`       | read   |
| `workflow.retryStep`                                                                                                                       | action | `journal:retry`       | low    |
| `workflow.setMetadata`, `workflow.addTags`                                                                                                 | action | `workflow:metadata`   | low    |
| `workflow.signal`                                                                                                                          | action | `workflow:signal`     | medium |
| `workflow.reschedule`                                                                                                                      | action | `workflow:reschedule` | medium |
| `workflow.replay`                                                                                                                          | action | `workflow:replay`     | medium |
| `workflow.resolveStep`, `workflow.skipUndo`                                                                                                | action | `workflow:resolve`    | high   |
| `workflow.cancel`                                                                                                                          | action | `workflow:cancel`     | high   |
| `workflow.limits.pause`, `workflow.limits.resume`, `workflow.limits.override`, `workflow.limits.reset`                                     | action | `workflow:limits`     | high   |

The run reads show `scope`, `tags`, `rootId`, `batchId`, `replayOf`, `startAt`, `delayedUntil`, `ttlAt` and the overrides (`maxAttempts`, `stepTimeoutMs`, `priority`); `metadata` is shown as the `payload` option allows. `workflow.runs` filters by `state` (`queued` and `expired` too), `name`, `version`, `parentId`, `stuck`, `tag`, `scope`, `rootId`, `batchId`, `from` and `to`. A run action's approval is taken on the run's revision: its version less its metadata and tag changes, so `setMetadata` and `addTags` void no approval, not even each other's, while any event that moves the run does. A limit action's approval is taken on the limit's `version` (`LimitView.version`), which only operator changes move; runs that take or free a slot do not. `workflow.replay` also takes a finished run. Its refusals are `JOURNAL_WORKFLOWS_ERROR_CODES`, `ARKI_JOURNAL_E010` to `E017` (a stale limit approval is `E010` too). The newer verbs answer the journal's own refusals with their codes and statuses: `journal.not_found` (an unknown limit), `journal.invalid` (too many tags, an override of a limit that caps nothing), `journal.conflict` (a reschedule of a run that has started) and `journal.workflow_busy` (a replay at a busy key, with its `limitName` and `reason`).

### Wait for an event

A signal comes from outside the app. An event wait is for the app's own events: it parks the run until an entity records one, with no effect in between. A process waits for `PaymentSettled` the way a person waits for a reply.

```ts
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';

type PrayerId = `pry_${string}`;
const prayers = pgTable('prayers', {
  id: varchar('id', { length: 256 }).primaryKey().$type<PrayerId>(),
  version: integer('version').notNull().default(0),
});
const j = initJournal({ tables: journalTables(), meta: z.object({ actorId: z.string() }) });

const PrayerReminderSet = j.event('PrayerReminderSet', z.object({ everyHours: z.int().positive() }));
const PrayerAnswered = j.event('PrayerAnswered', z.object({ how: z.string() }));
const prayer = j
  .entity('prayer', prayers)
  .create(PrayerReminderSet, () => ({}))
  .on(PrayerReminderSet, () => ({}))
  .on(PrayerAnswered, () => ({}));

export const reminder = j
  .workflow('prayer-reminder', {
    version: 1,
    input: z.object({ prayerId: z.templateLiteral(['pry_', z.string()]), everyHours: z.int().positive() }),
    startOn: {
      entity: prayer,
      event: PrayerReminderSet,
      id: e => `reminder:${e.entityId}:${e.seq}`,
      input: e => ({ prayerId: e.entityId, everyHours: e.data.everyHours }),
      timing: 'with-event',
    },
  })
  .step('due', ({ input }) => ({ at: new Date(Date.now() + input.everyHours * 3_600_000).toISOString() }))
  // Sleeps until the reminder is due, and any of these events cuts the sleep short.
  .waitFor('stop', {
    on: {
      prayer: {
        entity: prayer,
        events: [PrayerAnswered, PrayerReminderSet],
        match: ({ input }) => input.prayerId,
      },
    },
    until: ({ results }) => new Date(results.due.at),
    onTimeout: 'continue',
  })
  // `when` skips the push once an event stopped the wait, and a skipped step ignores `next`, so the run ends.
  .step('remind', ({ key }) => key, { when: ({ results }) => results.stop === null, next: 'due' })
  .finish(({ results }) => {
    if (results.stop === null) return 'no reminder left';
    // `via` names the label, and `event.type` narrows `data`.
    return results.stop.event.type === 'PrayerAnswered' ? results.stop.event.data.how : 'replaced';
  });
```

- `on` has one label per thing to watch. `entity` and `events` must belong together, and `match` must return that entity's id type: both are compile errors otherwise, and `workflow()` throws `BAD_DEFINITION` for a caller who skips the types. `match` runs once per visit, when the run gets to the wait.
- `where: ({ input, results, event }) => boolean` on a label passes over the events it refuses. It must decide from its arguments alone: it runs again on every read of the log.
- The result is `{ via: label, event }`, a union with one member per label. `event` is the recorded event, typed by the entity and the listed events, decoded as a job's event is, so its upcasters apply. `def.read` gives the same type, and checks the stored value with the event's schema.
- `timeout` is an age and `until` a function that gives a `Date`. Give one or neither. `onTimeout: 'fail'` (the default) fails the node. `onTimeout: 'continue'` goes on with `null`, which is how a wait doubles as a sleep that an event cuts short. `when` works as on a step.
- An entity must keep its events in `journal_events`, because a wait reads them there. A wait on a `'transient'` entity, or one with its own event log, throws `BAD_DEFINITION`.

**Which events count.** A wait counts every event since the run was admitted: after the event that started it for a `startOn`, after `RunStarted` for a direct start. So an event recorded before the worker reaches the wait is kept, and the run takes it on arrival without parking. A wait takes the oldest event it finds. A later visit in a `next` loop reads on from the last event that wait took, and a deadline moves nothing, so an event recorded between two rounds of a loop is there for the next round. One event is taken once per run, as a signal is: a second wait for the same type needs a second event.

**No wake-up is lost.** A parked wait writes one row per label in `workflow_waits`. Composing adds the effect `workflow.wake:<entity kind>`, with a job for every recorded event of a watched type, and the app writes none of this. A park takes a lock on the key `(entity kind, entity id)`, reads the log, and writes its row; the wake takes the same lock, then reads the rows. Whichever commits second sees the other. The rows are indexed by that key, so a wake never scans the running runs. Retention keeps what a wait needs: the sweeper never touches `journal_events` or a run that has not ended, and a run's rows go with the run.

**One winner.** A deadline and an event contend on the run's row, so one moves the run and the other finds it moved. An event that committed before the timer ran wins, even with its wake job still queued. A repeat of a wake job finds the event taken. `WaitEventTaken` on the run records each one, with the event's id as `deliveryId`.

**Costs.** Each recorded event of a watched type queues one job, whether or not a run waits for it. A changed `on` changes the shape hash, so it needs a new `version`.

**No copy of the event.** The node's result is stored as a pointer, `{ via, seq }`, and the event is read from `journal_events` when a body, `def.read` or an operator view asks for it. So `forget` on the entity reaches every run that took its events: an event with an erased form reads in that form in a parked run, a running run and a finished one, and no `workflow_runs`, `workflow_steps` or run event row holds the original. A run keeps going after its event is erased and reads the erased form from then on. What a body derives from the event (a step result, the output) is the workflow's own data, and `forget` does not rewrite it: derive nothing personal, or give that step its own retention.

### Stop a loop with `limits.transitions`

A `next` loop can run for as long as its condition holds, so every workflow has a cap: `limits: { transitions }`, 1000 by default. A **transition** is the first try of a node. Each visit of a node in a loop is one, and so is a node its `when` skips. A retry of a step and an undo are not. The run counts them in `workflow_runs.transitions`, written by the same event that schedules the node, so the count survives a crash and a restart.

A node that would be transition `transitions + 1` does not run. The run compensates, as it does for a deadline, and ends `failed` with `WorkflowTransitionLimit` as its error (`journal.workflow_transition_limit`, with `data.limit` and `data.transitions`). This holds whatever `onDeadStep` says: a loop that must stop does not wait for an operator. The stopped node's body never runs, so no work is done and lost. `transitions` on the stopped run is `limit + 1`: it counts the node that was refused.

Size the cap from the loop. A loop of `spin` then `rest` for `n` rounds makes `2n` transitions, plus the nodes before and after it. A reminder that goes round once a day for years needs `rounds * nodes in the loop`, and the prayer reminder above sets `limits: { transitions: 50_000 }` for that reason. A cap that is too low fails a healthy run, and one that is too high lets a bug loop for long. A run is checked against the cap in the code that runs it, so raising the cap in code lets the runs that are still open go on. A run that already ended `failed` stays failed.

### Start on an event

`startOn: { entity, event, timing, id, input }` starts a run when `entity` records `event`. `id` gives the run id and `input` the run's input, both from the recorded event: `e.entityId` has the entity's key type, `e.data` the event's data, and `input` must return the workflow's input, or it does not compile. Composing adds one effect for it, `workflow.start:<workflow name>`.

- `timing` is required. `'after-commit'`: a job written with the event starts the run after the commit. `'with-event'`: the run itself is written with the event.
- The job is written in the transaction that records the event, so the run starts once, even when that command is retried.
- The run starts with the app's `workflowMeta`, at the highest registered version, like `def.start`.
- An id that already has a run, whatever its input or version, starts nothing. The job ends done, not dead.
- Only the highest registered version may declare `startOn`. A lower one with `startOn` makes `compose` throw `BAD_DEFINITION`.

`timing: 'with-event'` writes `RunStarted`, the first scheduled node and its job in the event's transaction, through the same write path as inline projections. No body runs inline: the job runs after the commit, as always. What it changes is the moment the run exists. A rollback of the command removes the run, and a read after the commit finds it.

- A paused limit, or a join with nothing to join, queues the run. It never refuses, because the caller of the event has nobody to hand a refusal to. So `concurrency.onBusy: 'refuse'` with `'with-event'` is a type error, and `workflow()` throws `BAD_DEFINITION`.
- An input that fails the workflow's schema refuses the write with the schema's failure. An input over the payload limit is a bug in the mapping: it throws, and the transaction rolls back.

```ts run
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const orders = pgTable('orders', {
  id: varchar('id', { length: 64 }).primaryKey(),
  total: integer('total').notNull(),
  version: integer('version').notNull().default(0),
});
const OrderPlaced = j.event('OrderPlaced', z.object({ total: z.int().positive() }));
const order = j.entity('order', orders).create(OrderPlaced, e => ({ total: e.data.total }));

export const welcome = j
  .workflow('orders.welcome', {
    version: 1,
    input: z.object({ orderId: z.string(), total: z.int() }),
    startOn: {
      entity: order,
      event: OrderPlaced,
      timing: 'after-commit',
      id: e => `welcome:${e.entityId}`, // the order id: one run per order
      input: e => ({ orderId: e.entityId, total: e.data.total }),
    },
  })
  .step('thank', ({ input }) => `thanks for ${input.total}`)
  .finish();

const placeOrder = j.command(
  'orders.place',
  z.object({ id: z.string(), total: z.int().positive() }),
  { writes: [OrderPlaced] },
  (input, { write }) => write(order, input.id, () => [OrderPlaced({ total: input.total })]),
);

const journal = j.compose({ workflows: [welcome], workflowMeta: { actorId: 'system:workflow' } });
const { db, client } = await openJournalDb({ ...tables, orders });

orThrow(await journal.run(db, placeOrder, { id: 'ord_1', total: 500 }, { actorId: 'usr_ada' }));
await journal.drain(db); // workflow.start:orders.welcome starts the run
await journal.drain(db); // thank

const thanked = orThrow(await welcome.read(db, 'welcome:ord_1'));
if (thanked?.run.output !== 'thanks for 500') throw new Error('the order started the run');
await client.close();
```
