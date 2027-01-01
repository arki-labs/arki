# @arki/journal

> Write changes to a Postgres entity and keep an event history of them, in one transaction.

`@arki/journal` saves every change to a row in your Drizzle table and, in the same transaction, one immutable event that says what changed.

Use it when you need an audit trail or follow-up work (mail, webhooks, workflows) that must never get out of step with the row.

Contents:

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Words used here](#words-used-here)
- [Guides](#guides)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)
- [Documentation](#documentation)
- [Support](#support)

## Install

```sh
bun add @arki/journal drizzle-orm zod @arki/failure @electric-sql/pglite
# or
npm install @arki/journal drizzle-orm zod @arki/failure @electric-sql/pglite
```

`@electric-sql/pglite` is only for the quick start and for tests (`@arki/journal/testing` runs a Postgres inside your process). In a real app you also need a Postgres driver and:

1. Put the journal tables in your Drizzle schema with `journalTables()` from `@arki/journal/pg`.
2. Create them with your migration tool (`drizzle-kit`).

Other optional peers: `@arki/dot`, `@orpc/server`, `@arki/http`, `@kurrent/kurrentdb-client` (only for `@arki/journal/kurrentdb`).

## Quick start

One table, one event, one entity, one command. The database lives in memory.

```ts run expect
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const orders = pgTable('orders', {
  id: varchar('id', { length: 256 }).primaryKey(),
  total: integer('total').notNull(),
  version: integer('version').notNull().default(0), // the journal counts versions here
});
const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const OrderPlaced = j.event('OrderPlaced', z.object({ total: z.int().positive() }));
const order = j.entity('order', orders).create(OrderPlaced, e => ({ total: e.data.total }));

const placeOrder = j.command('placeOrder', z.object({ orderId: z.string(), total: z.int() }), { writes: [OrderPlaced] }, (input, { write }) =>
  write(order, input.orderId, () => [OrderPlaced({ total: input.total })]),
);

const journal = j.compose({});
const { db, client } = await openJournalDb({ ...tables, orders });
orThrow(await journal.run(db, placeOrder, { orderId: 'ord_1', total: 1200 }, { actorId: 'usr_ada' }));
console.log(JSON.stringify(await db.select().from(orders))); // the row, saved with version 1
await client.close();

```

```text
[{"id":"ord_1","total":1200,"version":1}]
```

## When not to use this

- You want a general event store with streams you read back. Reads here are plain Drizzle queries. Replay is for checks and repair, not for reading.
- You do not use Drizzle and Postgres. The tables and transactions assume both.
- You need exactly-once effects. Effects run at least once, after the commit. Make them safe to repeat with the job id.
- You need to run work outside a transaction. Every write is one transaction.
- You want a general job queue. The job table serves effects. For a queue, see [`@arki/queue`](https://www.npmjs.com/package/@arki/queue).


## Runtime support

The core and `@arki/journal/errors` load on Node, Bun, Deno and in the browser. The write path needs a Drizzle database on Postgres, so it runs where your driver runs (Node, Bun). See [docs/runtimes.md](docs/runtimes.md).

## Common tasks

### Say no to a request

A rule that rejects a request returns a failure. The command rolls back and `journal.run` hands the failure back, typed.

```ts run expect
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { isFailure, orThrow } from '@arki/failure';
import { CommandConflict, CommandNotFound, initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const orders = pgTable('orders', {
  id: varchar('id', { length: 256 }).primaryKey(),
  status: varchar('status', { length: 20 }).notNull(),
  version: integer('version').notNull().default(0),
});
const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const OrderPlaced = j.event('OrderPlaced', z.object({}));
const OrderPaid = j.event('OrderPaid', z.object({}));
const order = j
  .entity('order', orders)
  .create(OrderPlaced, () => ({ status: 'placed' }))
  .on(OrderPaid, () => ({ status: 'paid' }));

const input = z.object({ orderId: z.string() });
const placeOrder = j.command('placeOrder', input, { writes: [OrderPlaced] }, (args, { write }) =>
  write(order, args.orderId, () => [OrderPlaced({})]),
);
const payOrder = j.command('payOrder', input, { writes: [OrderPaid] }, (args, { write }) =>
  write(order, args.orderId, row => {
    if (!row) return CommandNotFound({ detail: 'Order not found' });
    if (row.status === 'paid') return CommandConflict({ detail: 'Order is already paid' });
    return [OrderPaid({})];
  }),
);

const journal = j.compose({});
const { db, client } = await openJournalDb({ ...tables, orders });
const meta = { actorId: 'usr_ada' };
orThrow(await journal.run(db, placeOrder, { orderId: 'ord_1' }, meta));

const first = await journal.run(db, payOrder, { orderId: 'ord_1' }, meta);
const second = await journal.run(db, payOrder, { orderId: 'ord_1' }, meta);
console.log(isFailure(first) ? first.code : 'paid'); // paid
console.log(isFailure(second) ? second.code : 'paid'); // journal.conflict
await client.close();
```

```text
paid
journal.conflict
```

### Run work after the commit

An effect runs after the commit, at least once. Use the job id as the idempotency key of anything outside.

```ts run expect
import { integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const orders = pgTable('orders', {
  id: varchar('id', { length: 256 }).primaryKey(),
  version: integer('version').notNull().default(0),
});
const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const OrderPlaced = j.event('OrderPlaced', z.object({}));
const order = j.entity('order', orders).create(OrderPlaced, () => ({}));
const placeOrder = j.command('placeOrder', z.object({ orderId: z.string() }), { writes: [OrderPlaced] }, (args, { write }) =>
  write(order, args.orderId, () => [OrderPlaced({})]),
);

// The effect runs after the commit. `jobId` is the same on every retry: use it to dedupe outside calls.
const orderMail = j.effect('order-mail', order, {
  OrderPlaced: e => {
    console.log(`mail for ${e.entityId}`); // mail for ord_1
  },
});

const journal = j.compose({ effects: [orderMail] });
const { db, client } = await openJournalDb({ ...tables, orders });
orThrow(await journal.run(db, placeOrder, { orderId: 'ord_1' }, { actorId: 'usr_ada' }));
// In an app, `journal.worker(db).start()` runs effects. A test drains them by hand.
await journal.drain(db);
await client.close();
```

```text
mail for ord_1
```

### Run a durable workflow

A workflow is a list of steps that survives a restart. Each step is saved when it finishes.

```ts run expect
import { z } from 'zod';

import { orThrow } from '@arki/failure';
import { initJournal } from '@arki/journal';
import { journalTables } from '@arki/journal/pg';
import { openJournalDb } from '@arki/journal/testing';

const tables = journalTables();
const j = initJournal({ tables, meta: z.object({ actorId: z.string() }) });

const confirm = j
  .workflow('orders.confirm', {
    version: 1,
    input: z.object({ orderId: z.string() }),
    output: z.object({ message: z.string() }),
  })
  .step('compose', ({ input }) => ({ text: `Order ${input.orderId} confirmed` }))
  .finish(({ results }) => ({ message: results.compose.text }));

const journal = j.compose({ workflows: [confirm], workflowMeta: { actorId: 'system:workflow' } });
const { db, client } = await openJournalDb(tables);

const started = orThrow(
  await journal.run(db, confirm.start, { id: 'confirm:ord_1', input: { orderId: 'ord_1' } }, { actorId: 'usr_ada' }),
);
await journal.drain(db); // in an app, the worker runs the steps
const done = orThrow(await confirm.read(db, started.runId));
console.log(done?.run.state, done?.run.output?.message); // completed Order ord_1 confirmed
await client.close();
```

```text
completed Order ord_1 confirmed
```

## Words used here

- **Entity**: a row in your own Drizzle table that the journal keeps up to date. It has an `id` and a `version`.
- **Event**: one immutable fact, such as `OrderPlaced`. Every change to an entity is one event.
- **Reducer**: the small function that turns an event into the new row (`.create` and `.on`).
- **Command**: the one way to write. It runs inside a transaction.
- **Projection**: a read model the journal updates in the same transaction (inline) or after it.
- **Effect**: work that reaches outside after the commit, such as a mail. It runs at least once.
- **Worker**: the loop that runs queued effects. One per process.
- **Dot**: the arki app framework (`@arki/dot`). Optional.
- **Foreman**: the operator console for arki apps (`@arki/admin`). Optional.

## Guides

Each page has a contents list.

| I want to | Read |
| --- | --- |
| See the quick start split across the files of a real app | [Full app layout](docs/app-layout.md) |
| Define commands, make them safe to repeat, run them from a request | [Commands](docs/commands.md) |
| Write events, reducers, transient events, events in another store | [Writing](docs/writing.md) |
| Run work after the commit, the worker, taps | [Effects and the worker](docs/effects.md) |
| Hooks, operating the job table, retention, queue jobs | [Operations](docs/operations.md) |
| Outgoing webhooks, inbox, relay | [Integrations](docs/integrations.md) |
| Durable workflows | [Workflows](docs/workflows.md), [Parallel branches](docs/parallel-branches.md) |
| The tables the journal creates | [Tables](docs/tables.md) |
| Use it in a Dot app, or the Foreman console | [Dot](docs/dot.md), [Foreman](docs/foreman.md) |
| Spans and debugging | [Observability](docs/observability.md), [Debugging](docs/reference.md) |
| Constants, error codes, the event graph helpers | [API reference](docs/api-reference.md) |
| Upgrade from an older version | [Upgrade guides](docs/upgrades/0.3.0-to-0.4.0.md) |

### For AI agents

Start at [`llms.txt`](llms.txt). Then open the part of the [agent guide](docs/agent-guide.md) that fits the task:

| Task | Read |
| --- | --- |
| Understand the model and the three objects (`j`, the entity builder, `journal`) | [The model](docs/agent-guide.md#the-model), [Three objects](docs/agent-guide.md#three-objects) |
| Set the journal up in an app | [Setup](docs/agent-guide.md#setup) |
| Add an event and react to it in the same transaction | [Add an event](docs/agent-guide.md#add-an-event-and-react-in-the-same-transaction) |
| Add an entity, with create and delete | [Add an entity](docs/agent-guide.md#add-an-entity-with-create-and-delete) |
| Add an effect that runs after commit | [Add an effect](docs/agent-guide.md#add-an-effect-that-runs-after-commit) |
| Add a command and run it from a request or a job | [Add a command](docs/agent-guide.md#add-a-command-and-run-it) |
| Add a durable workflow | [Workflows](docs/workflows.md), [agent guide: Workflows](docs/agent-guide.md#workflows) |
| Find out why a write failed | [Find out why](docs/agent-guide.md#find-out-why-a-write-failed), [Errors](docs/agent-guide.md#errors) |
| Check or repair a row, rebuild a read model | [Recovery verbs](docs/agent-guide.md#recovery-verbs) |
| Wire it in a Dot app, or ship journal pieces from a package | [Dot](docs/agent-guide.md#dot), [Shared packages](docs/agent-guide.md#shared-packages) |
| Watch or stop every command or effect run (tracing, logging, a circuit breaker) | [Hooks](docs/operations.md#hooks) |
| Change code inside this package | [Rules that bite](docs/agent-guide.md#rules-that-bite), [Do not clean these up](docs/agent-guide.md#do-not-clean-these-up) |

## Failure behaviour

A rule that rejects a request returns a failure value: check it with `isFailure`. A broken write or a bad declaration throws a `JournalError` with a `code`: match it with `isJournalError(error, 'CONFLICT')`, never on the message. Code your own app throws passes through unchanged.

| Failure or code | When | What you do |
| --- | --- | --- |
| `CommandNotFound` (`journal.not_found`) | The thing the request names does not exist. | Answer 404. |
| `CommandInvalid` (`journal.invalid`) | The input has the right shape but a rule refuses it. | Answer 400. |
| `CommandForbidden` (`journal.forbidden`) | This actor may not do this to this entity. | Answer 403. |
| `CommandConflict` (`journal.conflict`) | The current state does not allow it, or a receipt key was reused with other input. | Answer 409. |
| `ReceiptVanished` (`journal.receipt_vanished`) | A run with an idempotency key found the key taken, but a `pruneReceipts` removed the receipt at that moment. Nothing was written. | Run the command again with the same key. |
| `CONFLICT`, `VERSION_MISMATCH` | The row changed under you: a stale `expectedVersion`, a lost create race, a taken unique value. | Read the row again and retry the command. |
| `NO_ROW`, `ROW_EXISTS`, `UNKNOWN_EVENT` | The event does not fit the row: no `.create` for a new row, no `.on` for an existing one, or an event the entity does not declare. | Add the missing reducer, or fix the event. |
| `NO_HISTORY`, `HISTORY_GAP`, `FORWARD_PENDING`, `FORWARD_DIVERGED` | The event log cannot rebuild this entity: the row predates the journal, events are missing, or a forward job is waiting. | Use the recovery verbs in the agent guide. |
| `REPLAY_FAILED`, `UNSTABLE_SCHEMA`, `VALUE_MISMATCH` | A stored event cannot be decoded or applied, or the database stored another value than the reducer made. | Fix the event schema or the reducer. The write was rolled back. |
| `BAD_DEFINITION`, `ID_MISMATCH`, `IGNORED_FAILURE`, `INVALID_ACCEPT` | The declaration or the call is wrong: an event outside `writes`, a malformed id, a failure that was returned but ignored. | Fix the code. It throws at import time or rolls the run back. |

The full table of codes is in the [agent guide](docs/agent-guide.md#errors). With `commandErrors()` from `@arki/journal/orpc`, a returned failure answers the client with its code and status.

## Limits

- **One operation at a time.** One journal operation per transaction. Await every `write` and `run`. `Promise.all` over writes is a misuse.
- **Effects are at least once.** A job may run twice. Use the `jobId` as the idempotency key of the outside call.
- **Root database only.** `drain` and `worker` take the root database, never a transaction.
- **Receipt keys.** A key is at most 256 characters (`journal_receipts.key`). A longer key fails.
- **Version 1** means the journal created the row. A row that existed before starts at version 2.
- **Any worker claims any job.** Run the worker in the process that holds what its effects talk to.
- **The job table holds pending and dead work only.** Finished jobs leave. Retention decides what is kept.
- **Workflow steps are at least once.** A step can run again after a crash. The step body owns idempotency (`ctx.key`).
- **A loop is capped by `limits.transitions`** (1000 by default). A run that would pass it compensates and ends `failed` with `WorkflowTransitionLimit`. See [Stop a loop with `limits.transitions`](#stop-a-loop-with-limitstransitions).
- **Workflow values are small JSON.** The input, each result, each signal payload and the output must stay under `limits.payload` (65 536 bytes by default). A larger input makes `start` return `CommandConflict`; a larger result fails its step with `WORKFLOW_LIMIT`. A value must also come back from JSON unchanged (no `Date`, no class instance), or it is `UNSTABLE_SCHEMA`. Store big data elsewhere and keep a reference.


## Public imports

| Import                             | What it holds                                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `@arki/journal`                    | the portable core: `initJournal`, `need`, `jobId`, the command failures                                           |
| `@arki/journal/pg`                 | `journalTables()`, the table definitions                                                                          |
| `@arki/journal/errors`             | the command failures, `JournalError`, `isJournalError`. No Drizzle import, for browser code that matches on codes |
| `@arki/journal/contract`           | browser-safe, for oRPC contracts: `COMMAND_FAILURES`, the command and workflow failures, `CommandFailure`         |
| `@arki/journal/dot`                | the optional `@arki/dot` unit and feature slice (see Dot)                                                         |
| `@arki/journal/orpc`               | the optional oRPC error mapping (see Rejected rules)                                                              |
| `@arki/journal/http`               | `responseCache`, the Postgres cache for HTTP idempotency                                                          |
| `@arki/journal/http/webhooks`      | outgoing webhooks on the job table                                                                                |
| `@arki/journal/foreman`            | the job console and workflow console for Foreman (the operator console, `@arki/admin`)                                                                      |
| `@arki/journal/projection`         | the projection entry for Dot tooling                                                                              |
| `@arki/journal/testing`            | `openJournalDb(schema)`: in-memory PGlite with the schema pushed; `workflowHarness`, for workflow tests           |
| `@arki/journal/zod`                | the Zod schemas that decode stored values: `storedEventRowSchema`, `forwardArgsSchema`, `eventLogPositionSchema`  |
| `@arki/journal/postgres`           | `postgresEvents`: an event log in another Postgres database                                                       |
| `@arki/journal/kurrentdb`          | `kurrentEvents`: an event log in KurrentDB (optional peer `@kurrent/kurrentdb-client`)                            |
| `@arki/journal/event-map`          | the event graph helpers: which events an entity and a command can write                                         |
| `@arki/journal/event-log-contract` | `eventLogContract`, `ContractSkip`: the conformance suite for an event log adapter                                |


## Documentation

The guides are listed under [Guides](#guides). Upgrade guides are in [`docs/upgrades/`](docs/upgrades/0.3.0-to-0.4.0.md); the latest is [0.3.0 to 0.4.0](docs/upgrades/0.3.0-to-0.4.0.md). Spans and metrics: [Observability](docs/observability.md). Set `DEBUG=arki:journal:*` to print commands, writes, replays, drains and worker ticks.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the error `code` and the output of `DEBUG=arki:journal:*`.

## License

MIT — see [LICENSE](./LICENSE).
