# Commands

Define a command, run it, and make it safe to repeat.

Contents:

  - [Tracing](#tracing)
  - [Idempotent commands](#idempotent-commands)
  - [Idempotent HTTP requests](#idempotent-http-requests)
  - [Where commands run from](#where-commands-run-from)


`j.command(name, inputSchema, options, handler)` returns a plain value with `name`, `input` (the schema, so a procedure can reuse or `.pick` it), `writes` and the handler. Nothing is registered anywhere. The handler gets the parsed input and a context:

- `tx`: the command's transaction. Use it for reads, or for writes outside any entity.
- `meta`: the parsed metadata. Every `write` in the command records it.
- `write(entity, id, events)`: `journal.write` bound to `tx` and `meta`. `events` is `(row, { tx }) => pending events`, sync or async.
- `run(child, input)`: run another command in a savepoint of the same transaction, with the same `meta`.

`options.writes` lists the events the handler writes, and it is required. `write` takes only those events: anything else is a type error, and `writes: []` is a command that only runs child commands, whose lists are their own. The list stays on the command value as an exact tuple (`placeOrder.writes`), so code can read it before the journal boots.

A handler that gets past the types is stopped at run time: the first undeclared event fails the run with `BAD_DEFINITION`, naming the command and the event, and nothing commits, even when the handler catches the error. A helper that takes `write` names what it writes: `CommandWrite<Meta, Tx, typeof OrderPlaced | typeof OrderPaid>`, or `Pick<CommandContext<Meta, Tx, typeof OrderPlaced>, 'write' | 'tx'>`. A command can pass its `write` to a helper only when it declares at least those events. The types do not catch the other direction: an event in `writes` that the handler never writes compiles and runs.

`journal.run(source, command, input, meta)` parses `input` with the command's schema (`parseAsync`; a schema failure returns before the handler runs) and `meta` with the app schema, then calls the handler inside `source.transaction(...)`. The root database opens a transaction. A transaction opens a savepoint, so the caller still decides the commit. It returns what the handler returns. Errors pass through unchanged.

`journal.bind(source, meta)` is the door. It returns `(command, input) => journal.run(source, command, input, meta)`, so a request context or a job fixes the database and the actor once, and every call site passes only the command and its input. The caller still gives `meta`: the library never picks an actor. `source` follows the rules of `run`: a root database commits and wakes, a transaction joins and leaves the commit to the caller. `meta` is parsed on every call, not once at bind time. A bound runner is then exactly `journal.run`: a default in the meta schema is new for each command, and a bad `meta` rejects the call. The runner has the type `CommandRunner`, the type of a command context's `run`, so it can be passed to code that takes one.

Await every `write` and `run` before the handler returns. `run` waits for any operation still running, then fails the command and rolls back, because a transaction must not close with work in flight. If the handler threw, the handler's own error is reported. The low-level `journal.write` inside your own `db.transaction(...)` has no such guard: await every journal call before your transaction callback returns.

Inside a command, an uncaught failure anywhere rolls back everything the command did. A child failure the parent catches rolls back only that child. A command may touch no entity, one, or several; it may return any value. Command input is not stored, so it may hold Dates and transforms. Event data and `meta` keep the storage rules below.

The types are all inferred: the handler's `input` from the schema, `journal.run`'s `input` as the schema's input type, the return type from the handler, `row`, id and events in `write` from the entity, `tx` from the `db` given to `initJournal`, `meta` from the meta schema.

### Tracing

Every recorded event says where it came from. The library stamps three columns; the app never sets them.

- `commandId`: the `cmd_` id of the run that wrote the event. A child run gets its own. A bare `journal.write` has none.
- `causeSeq`: inside a workflow step's `ctx.run`, the `seq` of the event the job was for. So a reaction points at what it reacts to.
- `correlationId`: one id for the whole chain. A run from a workflow step continues the cause event's chain. A root run starts a new chain, unless `journal.run(db, cmd, input, meta, { correlationId })` or `journal.bind(db, meta, { correlationId })` seeds it, for example with the request id. A bare write starts its own chain.

The command context exposes `commandId` and `correlationId` for logs. To read a chain: `select * from journal_events where correlation_id = $1 order by seq`. Rows written before these columns existed have `null` in all three.

**OpenTelemetry spans.** The journal emits three spans through `@opentelemetry/api`, with the tracer `@arki/journal`. It installs no SDK: with none installed, the spans cost nothing and export nothing.

| Span              | Around                                                                               | Attributes                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `journal.command` | one command run, inside its transaction, around the command hooks                    | `journal.command.name`, `journal.command.id`, `journal.correlation_id`, `journal.command.idempotent`                                              |
| `journal.effect`  | one effect attempt, inside its lease, around the effect hooks                        | `journal.effect.name`, `journal.job.id`, `journal.job.attempt`, `journal.event.type`                                                              |
| `journal.step`    | the body or the undo of one workflow step attempt, inside its `workflow.step` effect | `journal.workflow.name`, `journal.workflow.version`, `journal.workflow.run_id`, `journal.step.name`, `journal.step.attempt`, `journal.step.phase` |

Each span ends with `journal.outcome`: `ok`, `failure` (a returned failure, with `failure.code`) or `defect` (a throw). A failure is not recorded as an exception event. A returned failure sets the error status only when it is a fault (`isFault`: status 500 or higher); an expected outcome (4xx) leaves the status unset. A throw always sets it. Inputs, payloads, meta, results and error messages are never attributes. The span is the active span while the work runs, so a command that an effect or a step runs is its child. A tracer or context manager that throws changes nothing: the work runs once and its result passes through.

### Idempotent commands

A webhook or a retried request can run the same command twice. `journal.run(db, cmd, input, meta, { idempotencyKey })` makes the second run answer like the first and write nothing. The first run records the key, the command name, the parsed input and its result in `journal_receipts`, inside its own transaction, so a receipt exists exactly when the run committed. A later run with the same key and the same input returns the stored result without running the handler; hooks still run and see `ctx.idempotencyKey`. The same key with another input, or with another command, returns `CommandConflict` (`journal.conflict`). A concurrent repeat waits for the first to commit, then replays it. A key cannot be reused inside its own run.

The result must survive JSON, because the replay returns the stored form; a result with a `Date` or a class instance fails the first run with `UNSTABLE_SCHEMA`. Return plain data: an id, a status, a version. A key from outside is scoped by the app: `${tenant}:${eventId}`, never the bare client value. A bound runner and a workflow step's `ctx.run` take the key per call: `runAs(cmd, input, { idempotencyKey })`.

A replay does not run the handler, so a permission check inside the handler does not run either. Put it in the command's `authorize` option: `j.command(name, input, { writes, authorize: (input, { tx, meta }) => ... }, handler)`. It runs inside the transaction on every call, a replay included, before the stored result is returned; it returns a failure (`CommandForbidden`, usually) to refuse, and a refused replay changes nothing. `journal.run` returns that failure, and the command's type includes it. A throw refuses too.

Receipts hold inputs and results, so they can hold personal data, and `forget` does not touch them. An app that keys personal flows prunes on a schedule: `journal.pruneReceipts(db, { before })`.

### Idempotent HTTP requests

Command receipts protect a command. A retried HTTP request also wants its whole response back, and that response is not part of the business transaction. For that, `@arki/journal/http` gives a `ResponseCache` on `journal_receipts` for the `idempotent()` middleware of `@arki/http/idempotency`:

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import { idempotent } from '@arki/http/idempotency';
import { responseCache } from '@arki/journal/http';

idempotent({ cache: responseCache(db, tables), scope, routes: ['POST /orders'], ttl: 86_400_000 });
```

Give it the root database, not a command's transaction. Cache rows use `http:` keys and `command = 'http.response'`. Pending reservations have no expiry. `begin` atomically claims a missing key or takes over an expired completed replay. `finish` checks the owner and atomically writes the response and expiry, starting replay retention at that moment. A missing or different owner returns `IdempotencyOwnershipLost`; database rejection returns the operation's unconfirmed failure with a private cause. Invalid replay data returns `IdempotencyReplayInvalid`. `abandon` releases only a pending reservation owned by the caller, after application reconciliation proves repetition safe. `pruneReceipts` preserves every unresolved reservation and every unexpired replay, even when its recording time is old.

Upgrade with all old writers stopped: drain active requests, inventory legacy pending rows, reconcile their application outcomes, and preserve unresolved rows with `expires_at = NULL` before reopening traffic. Do not delete a pending row merely because its old TTL elapsed. Mixed writer versions are unsafe: an old writer can restore expiry on an unresolved reservation. Store loss still needs durable application receipts to prevent duplicate business work.

For oRPC, `idempotent({ scope })` from `@arki/journal/orpc` reads `Idempotency-Key` from `context.headers`. Place it before `actorRun`: `os.use(idempotent({ scope: ctx => ctx.session?.user.id })).use(asActor)`. Each command the procedure runs then uses `${scope.length}:${scope}:${key}:${commandName}` as its receipt key (the length keeps a key with colons from reaching another scope), so a procedure with two commands replays both. The same effect without oRPC: `journal.bind(db, meta, { idempotencyKey, keyPerCommand: true })`.

### Where commands run from

The same `journal.run` serves every trigger. `journal.bind(db, meta)` is the same call with `db` and `meta` fixed. Checking who the caller is stays application code; business rules live in the command.

| Trigger   | Call                                                              | Notes                                                                     |
| --------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Procedure | `context.runCommand(command, input)`                              | The request context binds once: `journal.bind(db, { actorId: user.id })`. |
| Job       | `journal.run(db, command, payload, job.meta)`                     | The queue owns retries.                                                   |
| Schedule  | `journal.run(db, command, input, { actorId: 'system' })`          | A clear system actor; `meta` keeps its schema.                            |
| Webhook   | `journal.run(db, command, mappedInput, trustedMeta)`              | The adapter verifies the signature and maps the payload.                  |
| Task      | `run(command, input, { actorId: 'system' })`                      | See below. A task never imports the journal root.                         |
| Script    | `journal.run(db, command, input, { actorId: 'script:backfill' })` | One call per item; each is its own transaction.                           |
| Test      | `journal.run(db, command, input, meta)`                           | No procedure, no HTTP. The same validation and transaction.               |

An event that must run a command starts a task or a workflow. An effect only reaches out: its context has no `run`, so that call does not compile.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// src/features/orders/tasks.ts
export const closeAfterPayment = j.task(
  'close-after-payment',
  {
    version: 1,
    input: z.object({ orderId: z.string() }),
    startOn: {
      entity: order,
      event: OrderPaid,
      timing: 'after-commit',
      id: e => `close:${e.entityId}`,
      input: e => ({ orderId: e.entityId }),
    },
  },
  ({ input, run }) => run(closeOrder, { orderId: input.orderId }, { actorId: 'system' }),
);

// src/journal.root.ts
export const journal = j.compose({ workflows: [closeAfterPayment], workflowMeta: { actorId: 'system:workflow' } });
```

- `run(command, input, meta)` is `journal.run` on the root database that the worker or `drain` was given. It opens its own transaction and commits before it returns.
- `meta` names the actor. A workflow body may leave it out: the command then records the `workflowMeta` the app gave `compose`. The library never picks an actor.
- If the command throws, nothing of the command is committed, and `run` returns the throw as `TransactionDefect`. A body that throws it on is tried again by its retry policy. A body that returns it fails: a returned failure is final.
- If the body fails after `run` returned, the command stays committed and the body runs again. So the command can run twice. Make it safe: check the row and return `[]`, or pass `key` from the context in the input and store it. Or use a [command node](parallel-branches.md#command-nodes), which commits the command with its checkpoint, so it runs exactly once.
- A command that queues a job wakes the worker. A chain of jobs does not wait for the poll.
