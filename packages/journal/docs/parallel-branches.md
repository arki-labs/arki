# Parallel branches

Run workflow branches side by side, command nodes, limits, hooks and tests.

Contents:

  - [Command nodes](#command-nodes)
  - [Continue on a step's failure](#continue-on-a-steps-failure)
  - [Get an outcome: `settled` and `startAndWait`](#get-an-outcome-settled-and-startandwait)
  - [Concurrency and limits](#concurrency-and-limits)
  - [Lifecycle hooks](#lifecycle-hooks)
  - [Retention](#retention)
  - [Workflows in Dot](#workflows-in-dot)
  - [Testing](#testing)


`.parallel` runs branches side by side and joins them. Each branch is a function that gets a builder and returns its finished definition.

```ts skip="fragment: part of a workflow definition"
.parallel(
  'checks',
  {
    stock: b => b.step('reserve', ({ input }) => reserve(input)).finish(),
    payment: b => b.waitFor('paid', { signal: 'payment.settled', schema: settled }).finish(({ results }) => results.paid),
  },
  { wait: 'all' },
)
```

- **A branch is a child run.** It runs its own definition, named `<parent>/<node>/<branch>`, at the parent's version, with the parent's limits. It starts from a snapshot of the parent's input and results when the node starts. Branch node names must differ from the earlier nodes of the parent.
- **`wait: 'all'`**: the result is an object, one key per branch, holding each branch's output. A branch that fails or is cancelled fails the node.
- **`wait: 'any'`**: the result is `{ branch, result }` of the first branch to complete, and `branch` narrows `result`. The other branches are cancelled, and the node completes once each has stopped. A failed branch does not end the node while another may still complete. If none can, the node fails with `no branch of parallel '<name>' completed`.
- **Signals.** `def.signal(name)` with the parent's run id reaches every branch that waits for that name. Each branch gets its own delivery (`deliveryId:branch`), so a repeat changes nothing. Two waits for one name, in any branches, must share one schema object; types refuse a clash and name the signal.
- **Event waits.** A wait in a branch counts events from the parent's start, as a wait in the main line does. Moving a wait into a branch never changes what it sees.
- **Transitions.** Each branch run counts its own transitions against `limits.transitions`. The parent counts the node as one.
- **Versions.** A branch run is pinned to the parent's version. A new parent version has its own branch definitions, and running parallels finish on the old code.
- **Reading.** A branch can start with `b.output(schema)`, as a workflow has an `output`. The branch run checks its output with it when it finishes, and `finish` must return it. When every branch has one, `def.read` types the node (`all`: an object by branch; `any`: `{ branch, result }`, where `branch` narrows `result`) and checks the stored value with those schemas, so a stored value that no longer fits is `WorkflowReadMismatch`. If any branch has none, the read is `unknown`.

### Command nodes

A step runs at least once: a crash after its `run` and before its checkpoint runs the body, and the command, again. A command node has no body. The command runs as a savepoint inside the checkpoint's transaction, so the command's writes, the checkpoint and the next node's job commit together. A crash leaves all of them or none, and a job that runs again finds the node settled. Exactly once per node, on one condition: everything the command does is a write in that transaction. A command that calls a provider belongs in a step.

```ts run
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { defineFailure, isFailure, orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const orders = pgTable('orders', {
  id: varchar('id', { length: 64 }).primaryKey(),
  held: integer('held').notNull(),
  version: integer('version').notNull().default(0),
});
const FundsHeld = j.event('FundsHeld', z.object({ amount: z.int() }));
const FundsReleased = j.event('FundsReleased', z.object({}));
const order = j
  .entity('order', orders)
  .create(FundsHeld, e => ({ held: e.data.amount }))
  .on(FundsReleased, () => ({ held: 0 }));
const OverLimit = defineFailure('orders.over_limit', { status: 402, data: z.object({ limit: z.int() }) });

const hold = j.command(
  'orders.hold',
  z.object({ orderId: z.string(), amount: z.int() }),
  // `output` is what the run stores. The node's `results.hold` comes from it.
  { writes: [FundsHeld], output: z.object({ orderId: z.string() }) },
  async (input, { write }) => {
    if (input.amount > 100) return OverLimit({ limit: 100 });
    const held = await write(order, input.orderId, () => [FundsHeld({ amount: input.amount })]);
    return isFailure(held) ? held : { orderId: input.orderId };
  },
);
const release = j.command(
  'orders.release',
  z.object({ orderId: z.string() }),
  { writes: [FundsReleased] },
  (input, { write }) => write(order, input.orderId, () => [FundsReleased({})]),
);

export const checkout = j
  .workflow('orders.checkout', { version: 1, input: z.object({ orderId: z.string(), amount: z.int() }) })
  .command('hold', hold, ({ input }) => input, {
    accept: [OverLimit],
    undo: { command: release, input: ({ result }) => ({ orderId: result.orderId }) },
  })
  .step('tell', ({ results }) => (OverLimit.is(results.hold) ? `limit ${results.hold.data.limit}` : 'held'))
  .finish();

const journal = j.compose({ workflows: [checkout], workflowMeta: { actorId: 'system:workflow' } });
const { db, client } = await openJournalDb({ ...tables, orders });
const operator = { actorId: 'usr_ada' };

orThrow(await journal.run(db, checkout.start, { id: 'co_1', input: { orderId: 'ord_1', amount: 500 } }, operator));
await journal.drain(db); // the command is refused: its savepoint rolls back, the failure is the node's result
await journal.drain(db); // tell

const over = orThrow(await checkout.read(db, 'co_1'));
if (over?.run.output !== 'limit 100') throw new Error('the refusal is a real failure for later nodes');
await client.close();
```

- The input function, `when` and `undo.input` get plain data: `{ runId, key, input, results }`. They run no command and read no database, so the node stays one command.
- The result is what the command's `output` schema gives: `j.command(name, input, { writes, output }, handler)`. A command with no `output` stores `null`. The schema must fit what the handler returns: another schema does not compile. A result that fails the schema, or does not survive JSON, rolls the command back and fails the attempt.
- A refused command rolls back its savepoint, and the node's failure still commits. The node then fails like a step that returned a failure: `retry` with a `while` that accepts it tries again, and without one the step is dead, so `onDeadStep` decides (`'compensate'` fails the run, `'wait'` leaves it for an operator).
- `accept: [OverLimit]` names failures the run goes on from. Only failures the command returns compile. The savepoint stays rolled back and the failure is the node's result, so `results.x` and `def.read` have the type `Output | ReturnType<typeof OverLimit>`. The stored JSON is checked: a code no definition in `accept` knows reads as `WorkflowReadMismatch`.
- A last node with `accept` needs a function in `.finish`: a run's output is never a failure. `.finish()` without one does not compile (a definition built past the types throws `BAD_DEFINITION`).
- `undo: { command, input }` runs in compensation, in reverse order, exactly once, the same way. `input` also gets `result`, the stored result. A node that ended in an accepted failure did nothing, so its undo is skipped.
- `when` skips the node: the command does not run and the result is `null`. `retry` works as on a step. There is no `timeout`: a transaction is not the place to wait.
- The shape stores the kind `command` and the command names, so changing a node's command is a new shape. Bump the version.
- The input function's return gets no help from the command's type for literals, the same as `.child`. Write `kind: 'card' as const` for a field that takes a union of strings.

### Continue on a step's failure

A step that returns a failure is dead at once and follows `onDeadStep`. When a failure is a normal answer, such as a declined card, list it and the run goes on from it:

- `failures: [Declined]` lists the failure definitions the step may return. `onFailure: 'continue'` makes a listed failure the step's result. Any other returned failure still fails the step.
- The result type is the step's `output` plus the listed failures, so `Declined.is(results.card)` narrows it. The failure is stored as its own envelope (`serialize`) and read back with its own `dataSchema` (`revive`), also by `def.read`. A code the list no longer names reads as `WorkflowReadMismatch`.
- `onFailure: 'continue'` needs an `output` schema, so the stored result can be checked on read. A definition with `onFailure` and no `failures`, `failures` and no `onFailure`, or no `output` throws `BAD_DEFINITION` when it is built. The list is not tied to the body's return type.
- A continued failure did nothing to undo, so the step's `undo` is skipped for it, as for a command's accepted failure.
- A run's output is never a failure. A last node that can be a failure (a command with `accept`, a step with `onFailure: 'continue'`) needs a function in `.finish`, and `.finish()` without one does not compile. The definition still throws `BAD_DEFINITION` for an erased caller.

### Get an outcome: `settled` and `startAndWait`

A caller that must answer with the result, such as a request, can wait for a run. Both forms need the root database (a transaction handle is a type error and throws `BAD_ARGUMENT`), and neither ever cancels the run. A caller should normally take the run id; a bounded wait is a convenience.

- `def.settled(db, runId, { within })` returns the run, typed as `def.read` types it, once it has ended (`completed`, `failed`, `cancelled` or `expired`). If `within` passes first it returns the failure `WorkflowPending { runId }`. A run that does not exist, or belongs to another workflow, is `CommandNotFound`.
- `def.startAndWait(db, args, { meta, timeout, signal })` starts the run with `start`, then waits. It returns the output (`null` for a run with no output; `unknown` when the workflow declares no `output` schema, because nothing checks it), or `WorkflowRunFailed { runId, state, error }` for a run that ended `failed` or `expired`, `WorkflowRunCancelled { runId, reason }`, or `WorkflowPending { runId }` on a timeout or when `signal` aborts. A refusal of `start` or of the read comes back as it is.
- `within` and `timeout` are seconds, above 0 and at most 30 (`SETTLE_LIMIT_SECONDS`). A missing, zero or longer value throws `BAD_ARGUMENT`: a wait that long is a job, so take the run id.
- It polls the run, from a 10 ms pause growing to 250 ms. Nothing here wakes a worker: run one (`journal.worker`, or `drain` in a test).
- `startAndWait` needs the workflow in `compose({ workflows })`, which gives it the journal to start with. Otherwise it throws `WORKFLOW_UNKNOWN`.

```ts run
import { z } from 'zod';

import { defineFailure, isFailure, orThrow } from '@arki/failure';
import { initJournal, WorkflowPending, WorkflowRunFailed } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });
const Declined = defineFailure('pay.declined', { status: 402, data: z.object({ reason: z.string() }) });

export const charge = j
  .workflow('pay.charge', { version: 1, input: z.object({ amount: z.int() }), output: z.string() })
  .step('card', ({ input }) => (input.amount > 100 ? Declined({ reason: 'over the limit' }) : { chargeId: 'ch_1' }), {
    output: z.object({ chargeId: z.string() }),
    failures: [Declined],
    onFailure: 'continue',
  })
  .finish(({ results }) => (Declined.is(results.card) ? `declined: ${results.card.data.reason}` : results.card.chargeId));

const journal = j.compose({ workflows: [charge], workflowMeta: { actorId: 'system:workflow' } });
const { db, client } = await openJournalDb(tables);
const caller = { actorId: 'usr_ada' };

// A worker, as an app runs one. In a test `journal.drain` does the same.
let working = true;
const worker = (async () => {
  while (working) {
    orThrow(await journal.drain(db));
    await new Promise(resolve => setTimeout(resolve, 5));
  }
})();

const answer = await charge.startAndWait(db, { input: { amount: 500 } }, { meta: caller, timeout: 5 });
if (answer !== 'declined: over the limit') throw new Error('the declined card is the run\'s answer, not a failure');

const started = orThrow(await journal.run(db, charge.start, { input: { amount: 20 } }, caller));
const settled = await charge.settled(db, started.runId, { within: 5 });
if (isFailure(settled)) throw new Error(`not settled: ${settled.code}`);
if (settled.run.output !== 'ch_1') throw new Error('the typed run carries the output');

working = false;
await worker;
await client.close();
void WorkflowPending;
void WorkflowRunFailed;
```

### Concurrency and limits

`concurrency: { key, limit, onBusy }` on the workflow caps how many unfinished runs share one key, such as one sync per account. `key` gets the parsed input and returns a string of 1 to 256 characters. A parked run counts: it still holds its slot until it ends.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const sync = j
  .workflow('accounts.sync', {
    version: 1,
    input: z.object({ accountId: z.string() }),
    concurrency: { key: ({ accountId }) => accountId, limit: 1, onBusy: 'refuse' },
  })
  .step('pull', ({ input }) => pull(input.accountId))
  .finish();
```

- At the limit, `onBusy: 'refuse'` returns `WorkflowBusy` (`journal.workflow_busy`, status 409). Its data names the key, the limit and the running run ids of the caller's own `scope`, oldest first. No run is created.
- At the limit, `onBusy: 'join'` returns the oldest running run of the caller's own `scope` instead of a new one, so the caller follows the run already under way. With none in its scope, the start is `WorkflowBusy`.
- At the limit, `onBusy: 'queue'` creates the run all the same, in the state `queued`, and returns its `{ runId }`. Its events are `RunStarted` and `RunQueued` (which names the busy limit and `reason`). No node is scheduled and no job exists for it, so it does no work and holds no slot: no limit counts a queued run. Below, § Queued runs.
- The limit counts every run with the key, whatever its scope, so a key can cap work across tenants. What a start gets back never crosses its scope: the key comes from input, and two tenants can share one.
- The same start again (same `id`, same input) is the same run, never a busy key.
- A child run (`child`, `map`) is never joined: the run it would join reports to another parent. A busy child is `WorkflowBusy`, and its parent's node fails like any child that cannot start. A child of a workflow with `onBusy: 'queue'` queues instead, and its parent stays parked until it is promoted and ends.
- A `startOn` start that is busy and refused leaves its job dead with `WorkflowBusy`.
- The check runs inside the start's transaction, under a transaction-scoped advisory lock on the workflow name and the key. Two starts of one key on two connections take turns, so a race never overfills a key.

`concurrency` takes more limits than one per key. A start is admitted only when every limit it holds has room.

- `limit` caps the unfinished runs per `key` (it needs `key`), and `total` caps all unfinished runs of the workflow, whatever the key. Together they are the workflow's own limit, named `workflow/<workflow name>`.
- `shared` lists at most two limits made with `j.limit({ name, total?, perKey? })`. Each one counts every unfinished run that holds it, across all the workflows that list it. Its `perKey` counts the runs with this start's `key`, so a workflow that lists a limit with `perKey` needs a `key`.
- `onBusy: 'join'` joins only when the workflow's own `limit` is full: it answers the oldest run of the same workflow, key and scope. A full `total` or shared limit is `WorkflowBusy`.
- `onBusy: 'queue'` queues on any limit that blocks the start: full or paused, its own or a shared one.
- `WorkflowBusy` data also names the limit (`limitName`) and why (`reason`, one of `LIMIT_BUSY_REASONS`: `'full'` or `'paused'`). `limit` is the count that is reached, and `key` is `null` for a start without a key (only a `total` limit can block one).
- Every limit name a definition uses is known once it is composed: no separate registration. Two `j.limit`s with one name and other values make `compose` throw `BAD_DEFINITION`.
- Each limit has its own lock. A start takes it shared, then an exclusive lock per count it makes (`total`, or `perKey` of its key), in one sorted order. So two starts that count the same thing take turns, and starts of other keys do not wait.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// Three uploads at a time in all, and one per account, whichever workflow starts them.
const uploads = j.limit({ name: 'uploads', total: 3, perKey: 1 });

const importCsv = j
  .workflow('imports.csv', {
    version: 1,
    input: z.object({ accountId: z.string() }),
    concurrency: { key: ({ accountId }) => accountId, total: 10, shared: [uploads], onBusy: 'refuse' },
  })
  .step('load', ({ input }) => load(input.accountId))
  .finish();
```

An operator changes a limit at runtime with `journal.limits` (§ Operators), without a deploy. The change is stored in `journal_limits` with an event on the `journal.limit` entity that names the operator.

- `override(db, { name, total?, perKey? }, op)` replaces the code values until `reset`. `override(db, { name, key, perKey, ttl? }, op)` sets the `perKey` of one key, for `ttl` (`LIMIT_KEY_TTL`: 7 days by default, at most 30 days). An expired key override is ignored. `0` admits no run, so `perKey: 0` on a key blocks it.
- `pause(db, { name }, op)` admits no new run of any workflow that holds the limit: `WorkflowBusy` with `reason: 'paused'`, and no join (a workflow with `onBusy: 'queue'` queues the run). Runs that already hold it go on to their end. `resume` admits runs again. Pausing `workflow/<name>` stops one workflow, also one without `concurrency`: such a start reads only its pause, one primary-key lookup that finds nothing when no operator changed the limit.
- A verb takes the limit's lock exclusive, so it waits for the starts that are reading the limit. Once it returns, every new start sees the change.

#### Queued runs

A queued run waits for a slot. It starts (is promoted) when a slot can free, in the same transaction as the change that freed it:

- a run that held one of its limits ends (`completed`, `failed`, `cancelled` or `expired`): first the queued runs of that run's key, then any that hold one of its limits;
- an operator raises or resets an override, or resumes the limit (`journal.limits`, below): the queued runs of that limit;
- a key override runs out: it has no event of its own, so each `LimitKeyOverridden` queues a `workflow.limitTimer` job at its `until`, which looks at the queued runs of the limit then.

Promotion checks every limit of the candidate with the same gate and locks a start uses. The oldest queued run goes first (by when it was queued, then id). A candidate that still does not fit stays queued, and so do the later ones that the same busy limit blocks (of the same key, for a `perKey`): runs of one key start in the order they queued, and another key does not wait behind them. Each promotion checks at most `LIMIT_BOUNDS.promoteTries` (50) candidates; the rest wait for the next run end or operator change. So a run blocked only by a `total` can wait for several later changes when more than 50 older queued runs are blocked on other keys. Promotion never waits for a lock: a candidate that needs a limit lock another transaction holds (one the change has not taken already) stays queued for a later change, so a run end and a start never wait on each other in opposite orders. A promoted run gets `RunDequeued` and its first `NodeScheduled`, due at its `delay` start (`start_at`) when that is still ahead, else now.

- A queued run's `ttl` counts from when it was due, as for any run. If it is still queued at `ttl_at`, its `workflow.timer` job ends it `expired` (`RunExpired`, with no node skipped: it never had one). Promotion skips a run past its `ttl_at`.
- A deadline counts from when the run was due too: a queued run past it fails, like any run.
- `cancel` ends a queued run `cancelled` at once (`CancelRequested`, `RunCancelled`): nothing ran, so nothing is undone. It frees nothing.
- `reschedule` moves a queued run's `start_at` (and its `ttl_at` and deadline, which count from it). It stays queued; once promoted, its first node is due at the new time.
- `replay` is a start: through the gate, so it may queue.
- `journal.limits.get` and `list` show `queued`, the queued runs that hold the limit, next to `running`.

### Lifecycle hooks

`on: { success, failure, cancel, expired, complete }` on a workflow's options (or a task's) says what runs when a run ends. Each hook gets the run that ended (`runId`, `workflow`, `version`, `scope`, `tags`, `metadata`, the typed `input`, and `state`), the context of its job (`db`, `run`, `accept`, `signal`, `jobId`, `attempt`), and the definition's needs by name, as a step does. `success` also gets `output`: the `output` schema's output, checked again as `def.read` checks it, or `unknown` without a schema. `failure` gets `error`, the text of the run's error. `complete` runs for every end, after the specific hook, or alone; `ctx.state` says which end it was.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const charge = j.task(
  'billing.charge',
  {
    version: 1,
    input: z.object({ orderId: z.string() }),
    output: z.object({ receiptId: z.string() }),
    needs: { mailer: need<Mailer>() },
    on: {
      success: ({ input, output, mailer }) => mailer.receipt(input.orderId, output.receiptId),
      failure: ({ input, error, run }) => run(markUnpaid, { orderId: input.orderId, reason: error }),
      complete: ({ runId, state }) => log.debug('charge %s ended %s', runId, state),
    },
  },
  ({ input, key }) => payments.charge(input.orderId, { idempotencyKey: key }),
);
```

Hooks are durable, not callbacks:

- Composing adds one effect, `workflow.on`, when at least one definition declares `on`. A run end queues one job of it, in the transaction that ends the run. So a hook runs only after that commit: an end whose transaction rolls back runs nothing.
- The job calls the hooks of the run's own version, even after a newer version is deployed. A stranded run (its version is not registered) has a dead hook job, retried by an operator once the code is back.
- A hook runs at least once. A throw is retried as an effect's is (8 tries, 1 s up to 5 min), and a retry runs the specific hook again before `complete`. A returned failure is final: the job is dead. Make a hook idempotent, with `ctx.jobId` as the key of what it sends.
- The run has ended: a hook never changes its state, and `ctx.metadata` is the metadata as it ended. `ctx.run(command, input)` without a meta records the app's `workflowMeta`, as in a step.
- The end events do not name the workflow, so the job is queued for every run end of a compose with hooks; a run whose definition has no hook for that end ends its job as done. A compose with no `on` at all queues nothing.

### Retention

A finished run's row is kept for a while, then the sweeper deletes it. Its events stay. Set the time on `initJournal`, next to the job retention. A workflow's own `retention` option overrides it.

```ts
import { z } from 'zod';

import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';

export const j = initJournal({
  tables: journalTables(),
  meta: z.object({ actorId: z.string() }),
  retention: { workflows: { completed: '30d', failed: '180d', cancelled: '90d' } },
});

export const nightly = j
  .workflow('reports.nightly', { version: 1, input: z.object({}), retention: { completed: '1d' } })
  .step('build', () => 'done')
  .finish();
```

Defaults: `completed` 7 days, `failed` 90 days, `cancelled` and `expired` the same as `failed`. `'untilExported'` and `max` are refused: a run has no sink. A completed child whose parent has not finished is kept, because the parent may still undo it.

### Workflows in Dot

A feature lists its workflows with `journalHandlers(core, { workflows })` in `.usecases(...)`, with its effects and taps. The app passes `workflowMeta` to `journal({ j, workflowMeta })`. A workflow picks its deps from the feature with `needsOf((_: Deps) => ['payments'])`. A step gets the services of the feature that lists its workflow. A dep the feature lacks does not compile. Each workflow is an action in the manifest: `<name>@<version>.run`, with its signals in the meta.

```ts
import { z } from 'zod';

import { defineApp } from '@arki/dot';
import type { DepsOf } from '@arki/dot/feature';
import { defineFeature } from '@arki/dot/feature';
import { infra } from '@arki/dot/unit';
import { initJournal } from '@arki/journal';
import { journal, journalHandlers, journalWorker, needsOf } from '@arki/journal/dot';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

type Payments = { refund(paymentId: string, idempotencyKey: string): Promise<{ refundId: string }> };

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const { db } = await openJournalDb(tables); // the app's root database
const stripe = infra({
  name: 'stripe',
  provides: {
    payments: (): Payments => ({ refund: async (paymentId, key) => ({ refundId: `re_${paymentId}_${key}` }) }),
  },
});

// The feature declares what its workflows may use, in the core.
const core = defineFeature('refunds').needs({ payments: stripe.provides.payments });

const refund = j
  .workflow('payments.refund', {
    version: 1,
    input: z.object({ paymentId: z.string() }),
    needs: needsOf((_: DepsOf<typeof core>) => ['payments']),
  })
  .step('payBack', ({ input, key, payments }) => payments.refund(input.paymentId, key))
  .finish();

export const refunds = core.usecases({}, journalHandlers(core, { workflows: [refund] })).entrypoints();

export const app = defineApp('shop')
  .infra(infra({ name: 'db', provides: { db: () => db } }))
  .infra(stripe)
  .infra(journal({ j, workflowMeta: { actorId: 'system:workflow' } }))
  .features([refunds])
  .entrypoints(journalWorker());
```

`journalWorker()` runs the workflow jobs like any effect. A feature has one `journal` contribution, so it lists its effects, taps and workflows in one `journalHandlers` call.

### Testing

`workflowHarness({ setup })` from `@arki/journal/testing` gives a test an in-memory database and control of time, jobs and crashes. `workflowHarnessOn(db, { setup })` does the same on a database the test opened, such as a real Postgres with two pools for a race: the schema is the test's to push, and `close()` leaves it open. `setup` builds the runtime: `initJournal`, the definitions and the compose. It returns `tables`, `journal` and the definitions the test uses. The harness adds:

- `tick(age)` moves time forward by shifting the stored due times back. Now stays now, so a body that reads `Date.now()` and a query that reads `now()` keep agreeing.
- `tickTo(at)` moves time forward to `at`, read from a row `tick` moves, such as a run's `wakeAt`.
- `drain()` runs jobs until none is due.
- `dueJobs()` lists what a worker could claim now, in claim order. `release(job => boolean)` runs the first job the function picks and no other, so a test can put an event, a wake and a timer in the order it wants to see.
- `crash()` is a restart: the rows stay, and `setup` runs again, so the journal and the definitions are new.
- `close()` closes the database.

```ts run
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { workflowHarness } from '@arki/journal/testing';

const sent: string[] = [];

const h = await workflowHarness({
  setup: () => {
    const tables = journalTables();
    const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });
    const reminder = j
      .workflow('trial.reminder', { version: 1, input: z.object({ email: z.string() }) })
      .sleep('wait', '7d')
      .step('remind', ({ input }) => void sent.push(input.email))
      .finish();
    return { tables, journal: j.compose({ workflows: [reminder], workflowMeta: { actorId: 'system' } }), reminder };
  },
});

orThrow(
  await h.journal.run(
    h.db,
    h.reminder.start,
    { id: 'trial_1', input: { email: 'ana@example.com' } },
    { actorId: 'usr_ada' },
  ),
);
orThrow(await h.drain()); // parked on `wait`
h.crash(); // the process restarts: new journal, same rows
await h.tick('7d');
orThrow(await h.drain());

console.log(sent, orThrow(await h.reminder.read(h.db, 'trial_1'))?.run.state);
await h.close();
```

Start, signal and read in a test go through the definitions, as in an app. After `crash()`, read `h.journal` and the definitions from the harness again: the old ones belong to the dead runtime.
