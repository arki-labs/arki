# Writing: the low-level write, events and reducers

The low-level write, transient events, events in another store, reducers, rejected rules and changing events later.

Contents:

  - [Many entities in one call](#many-entities-in-one-call)
  - [Transient events](#transient-events)
  - [Events in another store](#events-in-another-store)
  - [Rows that existed before the journal](#rows-that-existed-before-the-journal)
  - [Erasure](#erasure)
  - [A row removed outside the journal](#a-row-removed-outside-the-journal)
  - [The key column](#the-key-column)
  - [One operation at a time per transaction](#one-operation-at-a-time-per-transaction)
  - [The app's transaction type](#the-apps-transaction-type)
  - [Reducers](#reducers)
  - [Upgrading command and durable job outcomes](#upgrading-command-and-durable-job-outcomes)
  - [Rejected rules](#rejected-rules)
  - [Changing reducers later](#changing-reducers-later)
  - [Changing events later](#changing-events-later)
  - [Async projections](#async-projections)


`journal.write(tx, entity, id, { meta, events })` is what a command's `write` calls. Use it directly only when there is no command: a one-off migration step, or a test that needs a specific `meta` per write. `events` is the function that looks at the locked row, checks the rules, and returns the events to append. It runs after the row is locked, inside the write's savepoint, and receives that savepoint as `{ tx }`, so it can read related rows under the lock. It may be async. It only accepts events declared on the entity; the row type, the id type and the event data types are all inferred. When a rule says no, `events` returns a failure instead, such as `CommandNotFound({ detail: 'Order not found' })`: the savepoint rolls back, nothing is written, and `write` returns that failure. A command handler returns it on (`if (isFailure(paid)) return paid;`), and the whole command rolls back. Going on to a success is `IGNORED_FAILURE` (see Rejected rules).

`expectedVersion` is the row version the caller saw. If the stored version differs (0 for no row), the write is refused with `CONFLICT` before `events` runs. A command passes it on: `write(order, id, events, { expectedVersion: input.version })`. The client sends the version it rendered; `commandErrors()` turns the refusal into a 409 that asks it to reload. This is how concurrent editors and stale game moves are caught without a hand-written version compare.

A row insert that hits a unique constraint is `CONFLICT` too, for every entity: a create that lost a race, or a column value another row already holds. The write rolls back with its events. To give the caller a clear answer on the retry, check a value that must be unique inside `events` and return a failure when it is taken.

`write` returns `{ row, events }`, or the failure `events` returned: the stored row after the write (`null` after a delete) and the recorded events, each with `seq`, `id`, `entityId`, `version`, `meta`, `recordedAt` the trace `commandId`, `causeSeq`, `correlationId` (see Tracing), and `erasedAt` (see Erasure). An entity can be created again after a delete; its version continues from the last event.

### Many entities in one call

`journal.writeMany(tx, entity, { meta, items })` is `write` for many entities of one kind, for bulk work such as a rebuild or an import. Each item is `write`'s `id`, `events` and `expectedVersion`; `meta` is parsed once for all. The statements are per call, not per entity: one append lock, one locking read of every row (in key order, so two calls that share rows cannot deadlock), one log-top read, one seq stamp, one event append, one insert of the new rows, one jobs insert and one wake. A row that exists is updated or deleted with one statement of its own.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const written = await db.transaction(tx =>
  journal.writeMany(tx, book, {
    meta,
    items: rows.map(row => ({ id: row.id, events: () => [BookAdded({ title: row.title })] })),
  }),
);
if (isFailure(written)) return written;
// written[i] is items[i]'s { row, events }
```

The result is each item's `{ row, events }` in input order. It is all or nothing: a refusal of any item (a failure `events` returns, a `SchemaFailure`, `CONFLICT`, `ROW_EXISTS`, `NO_ROW`) rolls the whole call back and comes back as `write` gives it, and a `JournalError` names that item's id. A unique violation on the insert of the new rows is `CONFLICT` naming the batch, because one statement cannot say which row hit it. No items is an empty result and no SQL. More than `BATCH_LIMIT` (1000) items, or one id twice, returns `InvalidInput` before any SQL.

Two things differ from a loop of `write`. Every item's `events` runs before any item is stored, so it does not see the other items' rows. Inline projections and `with-event` workflow starts run after every row of the call is saved, item by item in input order and each item's events in version order. The call is one correlation chain. A command's context has no `writeMany`, and `adopt` stays one entity per call. On an in-memory PGlite, 1,000 creates take about 8× less time through `writeMany` than through a loop of `write` (`bench/write-many.bench.ts`).

### Transient events

By default every entity keeps its events: `initJournal({ tables })` means `initJournal({ tables, events: 'stored' })`. An entity whose history is worth nothing (a draft, a cursor, a row that is rebuilt anyway) can skip the log. The setting is a journal default with a per-entity override, either way:

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const j = initJournal({ tables, events: 'stored' }); // the journal default; 'transient' flips every entity
const draft = j.entity('draft', drafts, { events: 'transient' }); // this entity keeps no events
const order = j.entity('order', orders, { events: 'stored' }); // stored, even under a transient default
```

A transient write does everything a stored write does except the `journal_events` insert: the append lock, the row lock, `expectedVersion`, the rules in `events`, the reducers, the row save, inline projections and effect jobs. The recorded events exist in memory. They get a real `seq` from the events table's own sequence, so `seq` stays the global write order across both kinds, and `recordedAt` from the transaction's `now()`; the write returns them as usual. An effect job for such an event has `event_seq` null and the event's copy in `args`, as every effect job does. Two creates of one id that race are `CONFLICT`, caught by the row's own key instead of the log's index.

| Feature                                                              | `stored` | `transient`                                                  |
| -------------------------------------------------------------------- | -------- | ------------------------------------------------------------ |
| Row, version check, `expectedVersion`, inline projections, receipts | works    | works                                                        |
| Effects                                                              | works    | works; `event_seq` null, the event in `args`                 |
| `replay`, `verify`, `repair`, `forget`, `adopt`                      | works    | `NO_HISTORY`                                                 |
| Async projections, taps                                              | works    | refused at `compose` with `BAD_DEFINITION`                   |
| `rerun`                                                              | works    | `NO_HISTORY`                                                 |
| Durable workflows                                                    | works    | works: `workflow.run` always stores its events               |
| Audit by command or correlation id, an event browser                 | works    | nothing to show                                              |

Two things to know. `version` counts one row's lifetime, not the id's: a transient entity created again after a delete starts at version 1, where a stored entity continues from its last event. And `forget` is refused, so personal data in a transient event lives only in the effect jobs' `args`, until the job leaves the archive (`retention.archive`).

To switch an entity to `'stored'` later, change the setting and `journal.adopt` each row before its first write: the row keeps its values, gets a create event as version 1, and its version becomes 1 (see Rows that existed before the journal). A row written to after the switch and before its adopt has a log that starts above 1; adopt refuses it with `CONFLICT`, and that row's history stays partial.

### Events in another store

`events` also takes an event log: an object with `append`, `stream` and `highestVersion`, and optionally a global order (`all`) and `erase` (the `EventLog` type). It can live in another Postgres database, an event store or any append-only store. Check an adapter with the suite in `@arki/journal/event-log-contract`: `eventLogContract(makeLog)` returns plain `{ name, run }` cases for any test runner, and a case that does not apply to the log throws `ContractSkip`.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const order = j.entity('order', orders, { events: kurrentLog }); // this entity's events go to that log
```

A log that joins the row's transaction (`canJoinTransaction: true`, `bind(db)`) is written with the row, as `'stored'` is. A log that cannot join is **forwarded**. The write commits the row, inline projections, effect jobs and one `forward` job that carries its events, all in the app database. The worker appends them to the log after the commit. The row is always right; the log lags.

- **Order.** One entity's forward jobs form a stream (`stream` and `stream_position` on `journal_jobs`). A job runs only once no earlier job of its stream is left in the table, dead ones included, so the log never gets a hole.
- **The ladder.** Before it appends, the worker reads the log's top. Below the job's version: an earlier batch has not landed, so the job waits and tries again; it never dies of waiting. At or above: `append` takes the batch, or acks it when the same event ids are already there. Other events at those versions are `FORWARD_DIVERGED`: something else wrote to the log, and the job dies at once.
- **A diverged stream.** Find what wrote to the log. Then `discard` the dead job (it is allowed only once the log holds every version the job carries) and `repair` the row from the log, or remove the foreign events and `retry` the job. `cancel` never takes a forward job, and `purgeDead` keeps a dead job that later jobs of its stream wait behind.
- **Lag.** `journal.forwardLag(db)` returns `{ pending, dead, oldestEnqueuedAt }`. Effects run from the write's own events, so an effect may run before the log has its event.
- **Versions.** A create on a missing row continues the version count: from the last pending forward job, or from the log when none is pending. That one read of the log happens while the write holds the append lock.

| Feature                                                   | forwarded                                                  |
| --------------------------------------------------------- | ---------------------------------------------------------- |
| Row, version check, inline projections, effects, receipts | works                                                      |
| `replay`, `verify`, `repair`                              | read the log; `FORWARD_PENDING` while a forward job waits  |
| `forget`                                                  | needs `erase`; `FORWARD_PENDING` while a forward job waits |
| Async projections, `rerun`                                | need `all`; all of a projection's entities share one log   |
| Taps                                                      | refused at `compose`: they read only `journal_events`      |
| Durable workflows                                         | `workflow.run` always uses the built-in log                |

One entity kind has one log: declaring it twice with two different logs is `BAD_DEFINITION`. A forward job carries the write's events in `args`, and the archive keeps finished jobs (7 days by default): `forget` erases the archived copy too, and the archive sink gets only the event headers.

#### Another Postgres database

`postgresEvents` from `@arki/journal/postgres` keeps an entity's events in a second Postgres database. Put `eventLogTables()` from `@arki/journal/pg` in that database's schema module and migrate it there. The log cannot join the app's transaction, so its entities are forwarded.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import { eventLogTables } from '@arki/journal/pg';
import { postgresEvents } from '@arki/journal/postgres';

export const eventStoreTables = eventLogTables(); // in the event store's schema module
const storeLog = postgresEvents({ db: eventStoreDb, tables: eventStoreTables });
const order = j.entity('order', orders, { events: storeLog });
```

It has every part of the log: `all`, so async projections and `rerun` work, and `erase`, so `forget` works. Workers append to different entities at the same time, so a later row can commit before an earlier one. `all` therefore orders events by the appending transaction (`transaction_id`, then `seq`), and reads only rows below the oldest transaction still open on that server. A reader never moves past a row that could still commit behind it. The cost: one long transaction on that Postgres server holds async projections back until it ends. Its positions look like `"transaction id:seq"` and have no `distance`.

#### KurrentDB

`kurrentEvents` from `@arki/journal/kurrentdb` keeps an entity's events in KurrentDB (formerly EventStoreDB), through `@kurrent/kurrentdb-client`. Its entities are forwarded.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
import { KurrentDBClient } from '@kurrent/kurrentdb-client';
import { kurrentEvents } from '@arki/journal/kurrentdb';

const client = KurrentDBClient.connectionString`kurrentdb://localhost:2113?tls=false`;
const order = j.entity('order', orders, { events: kurrentEvents({ client }) });
```

- **Streams.** One entity is one stream, `<kind>-<entityId>`, so KurrentDB's `$ce-<kind>` category groups a kind. A kind must not contain `-` (`BAD_DEFINITION`). `prefix` puts every stream of the log under one name, such as `'billing.'`, for several apps or test runs on one cluster.
- **Events.** The event's type and data are KurrentDB's own fields; everything else of the journal event sits in its metadata under `journal`. Data must be a JSON object, array or string. KurrentDB takes only UUID event ids, so each event gets a UUIDv5 of its journal id, and a retried append carries the same ids.
- **Appends.** Each batch is one atomic append with the stream's expected revision. A repeat KurrentDB does not recognise is read back and acked when the same journal events are there.
- **Order.** `all` reads `$all`, which is KurrentDB's commit order. Positions look like `"commit:prepare"` and have no `distance`.
- **forget** is refused (`NO_HISTORY`): KurrentDB cannot rewrite an event in place. A `copyLog` into KurrentDB carries an erased event's erased data, without the erase stamp.

#### Switching an entity's store

Changing `events` on an entity that already has events is a migration, not a setting. After a switch to a new log, the first forward job expects version N, the new log is at 0, and the job waits forever. A switch back would make the next write leave a gap. Copy the history first:

1. Pause writes to the kind and drain its forward jobs.
2. `await journal.copyLog(db, order, { to: storeLog })` copies the kind's events from the log it uses now into `to` (`'stored'` is the built-in log). Ids, versions, seqs and schema versions stay as they are, and an erased event is erased again where `to` can erase. It is refused while forward jobs of the kind wait (`FORWARD_PENDING`), onto the log the kind already uses (`BAD_DEFINITION`), and from a log without `all`. It is safe to run again after a crash: an event that is already there is skipped.
3. Flip the entity's `events` setting, deploy, and resume writes.
4. `reset` the async projections that read the kind: their positions belong to the old log.

The old log keeps its copy. Delete it yourself if it holds personal data, because `forget` reaches only the log the entity uses.

### Rows that existed before the journal

A row the journal creates gets version 1 from its create event. A row that was there first (stored `version` 0, no events in the log) can still be written to, but its history starts at version 2: the first write treats the row as version 1 and records its event as version 2. Version 1 therefore always means "created from nothing". `replay`, `verify` and `repair` need a history that starts at version 1 and throw `NO_HISTORY` otherwise, because folding a partial history from nothing would pick the wrong reducers and build the wrong row. They also need every version up to the top, and a live row no newer than its log, and throw `HISTORY_GAP` otherwise: an event lost after it was written must be restored, not folded around.

To bring such a row in properly, adopt it before its first write. `journal.adopt(tx, entity, id, { meta, events })` takes a row at any version whose log is empty, calls `events(row)` for exactly one create event built from the stored row, and checks that the event's `.create` reducer rebuilds the row exactly, column by column (`version` aside). If it does, the event is recorded as version 1 and the row moves to version 1: the history is complete, and `replay`, `verify` and `repair` work from then on. If it does not, `VALUE_MISMATCH` names the column and nothing changes. A missing row is `CONFLICT`. So is a row whose log is not empty: the journal already knows it, or it was written to after its events started being stored, and its history cannot be completed any more. Projections run and effects are queued as for any write, because the event is the app's own. Run it once per row, in a migration or a one-off script, before the app writes to the row.

The same call switches an entity from `events: 'transient'` to `'stored'`: change the setting, then adopt each row before its first write. A row the transient entity left at version 12 comes out at version 1, because its history starts there; a client that still holds `expectedVersion: 12` gets `CONFLICT` once and reads the row again.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
await db.transaction(tx =>
  journal.adopt(tx, order, id, {
    meta: { actorId: 'migration' },
    events: row => [OrderPlaced({ customerId: row.customerId, total: row.total })],
  }),
);
```

### Erasure

Personal data written into an event stays in the log until the log forgets it. An event that can hold personal data declares its erased form: `j.event('MessageSent', schema, { erased: data => ({ ...data, content: '' }) })`. The erased form keeps everything that is not personal and must still fit the event's own schema. An event without one holds no personal data and is never touched.

`journal.forget(db, entity, id)` rewrites every stored event of that entity that has an erased form to it, sets `erased_at` on those rows, and then repairs the row from the rewritten log, so the row and its history agree. All in one transaction. An erased form the schema rejects is `BAD_DEFINITION` and nothing changes. A history replay cannot rebuild, such as a legacy row that was never adopted, is `NO_HISTORY` and nothing changes: adopt it first. Running it twice is safe; the first erased time is kept. It returns `{ erased, row }`.

When several people write to one entity, such as a conversation, pass `only` to erase one person's events and keep the others': `journal.forget(db, conversation, id, { only: e => e.meta.actorId === userId })`. It sees each event as replay decodes it. Events it answers `false` for keep their data and their stamp.

A workflow run that waited for one of the entity's events keeps no copy of it: the run stores a pointer to the event, so the erased form is what every run reads after `forget` (see [Wait for an event](workflows.md#wait-for-an-event)).

Projections are not rerun and no job is queued: the app owns its read models and forgets them itself, in the same request. Recorded events carry `erasedAt`, so a projection that is rerun later can tell an erased event from a live one.

### A row removed outside the journal

If a row is deleted by hand while its log says it exists, the next write that would create it throws `CONFLICT`. Write would apply `.create` where replay applies `.on`, and the two would disagree. Run `repair` to restore the row from the log, then write again. A row the journal deleted is fine: its log ends with the delete, and a create continues the version sequence.

### The key column

Names are non-empty and well-formed text: at most 64 characters for an entity kind, and 128 for an event type or an effect name. `j.entity`, `j.event` and `j.effect` throw otherwise.

The key column is `id` unless the entity names another one by its property name: `j.entity('profile', profiles, { key: 'accountId' })`. The name is checked against the table's columns at the type level and must be one property name, not a union. The column must hold a string, be `notNull`, and be the primary key or unique, either on the column (`.primaryKey()`, `.unique()`) or at table level as a single-column `unique()`, `uniqueIndex()` or `primaryKey()`. A `uniqueIndex` with a `where` does not count: it is unique only inside that subset. `j.entity` checks this and throws otherwise. The id argument of `write`, `replay`, `verify` and `repair`, the key on the `.on` row, and `entityId` on every recorded event all have that column's own type (for example a branded `AccountId`). `journal_events.entity_id` stores the string.

The journal compares keys as exact strings, so the key column must not treat two different strings as one key. Four rules:

- `text` and `varchar` (with or without a length) are allowed, with the database's default, exact comparison. Do not give them a case-insensitive collation. `varchar(256).$type<Branded>()` is fine.
- An id is at most 256 characters, or the column's own length if that is smaller, counted in Unicode code points. It must not be empty. `write`, `replay`, `verify` and `repair` refuse any other id with `ID_MISMATCH`, before they touch the database. Nothing is trimmed or cut for you.
- An id must be well-formed text. An id with an unpaired surrogate (such as `"x\uD800"`) is refused with `ID_MISMATCH`, before the database is touched. The driver would store it as U+FFFD and it would reach the history of another id. Nothing is replaced for you.
- `uuid` is allowed, but ids must be lower-case and hyphenated. `write`, `replay`, `verify` and `repair` refuse any other spelling with `ID_MISMATCH`, before they touch the database. Nothing is lower-cased for you.
- Every other type (`citext`, `char(n)`, numbers) is refused when the entity is defined. So is a custom column type (`customType`), even one that reports `text` or `varchar(n)`, because its mapping can change the string.

Why: if the database sees two spellings as one key but the log sees two, one entity gets two histories, and `repair` could replay only half. `ReducerValues<Tbl, Key>` omits the key column and `version`.

The id you pass must be exactly the key the database stores. Some columns treat two spellings as one key, such as a `uuid` (upper and lower case) or case-insensitive text. The journal logs events under the string you pass, so a second spelling would split one history in two. It refuses any id that differs from the stored key with `ID_MISMATCH`, and writes nothing. For `uuid` keys, pass the lower-case form.

### One operation at a time per transaction

Savepoints are a stack. Two `write` or `run` calls open on one transaction at the same time would release each other's savepoint, so a caught failure of one could erase what the other wrote. A transaction therefore holds one journal operation at a time: await each `write` and `run` before starting the next on the same transaction. A second one started early waits for the first to settle, then rejects with an error naming the command or entity. A child command runs on its own savepoint, so a `run` inside a `run` is fine, and so are operations on the root database, which get separate transactions.

### The app's transaction type

`initJournal({ tables, meta })` types the command's `tx`, `write`'s `tx`, `events`' `{ tx }` and projection handlers' `tx` with the structural `DbHandle`. To use the app's own Drizzle transaction type instead, so repositories typed against it fit, pass the app's database once: `initJournal({ tables, meta, db })`. `tx` is then that database's transaction type. `db` is read for its type only (see Effects for the forms it takes). `run` and `rerun` then take any database that opens those transactions; `drain` and `worker` take the app's root database.

### Reducers

Events are read-only. A reducer, projection or effect that tries to change `e.data` or `e.meta` gets a `TypeError`. Copy first: `[...e.data.items].sort()`.

An `.on` reducer receives the reducer-shaped state (`ReducerRow<Tbl, Key>`: the insert shape plus the key column and `version`) and returns a patch, `Partial<ReducerValues<Tbl, Key>> | null`. The patch is merged onto the state. A key set to `undefined` means unchanged. `events(row, { tx })` still receives the stored `Row<Tbl> | null`.

Columns that every `.create` reducer sets are required on the `.on` row. A column one create leaves to its database default, sets on one branch only, or may set to `undefined`, stays optional. The rule: every `.create` comes before the first `.on`. After the first `.on` the builder has no `.create`, and calling one anyway throws, because a later create could leave out a column the `.on` was promised. An `.on` declared before any `.create` sees the plain insert shape.

One event may have both a `.create` and an `.on` reducer, for an event that may open an entity or update it (a grant, a flag). The fold picks by state: no row runs the create reducer, a row runs the on reducer. An event with only a create reducer on an existing row is `ROW_EXISTS`; an event with only an on reducer and no row is `NO_ROW`. Declaring the same event twice in the same mode throws at definition time.

A reducer must produce each value in the form the database stores. If the database would round or trim it, the write is refused with `VALUE_MISMATCH`. The message names the entity, id and column, and shows both values. For a `numeric(10,2)` column, a reducer that returns `"1.234"` is refused, because the database stores `1.23`. Return `"1.23"` instead. Why: `replay` and `repair` recompute the row from reducer output. Later reducers read the stored row. If the two differ, a correct balance drifts. For a JSON column, a reducer may produce plain objects, full arrays, strings, numbers, booleans and `null`. A `Map`, a `Set` or an array with holes is refused, because JSON storage would lose its contents. A custom column may hold a value object: a class instance with an `equals` method, such as a Temporal `Instant` from `@arki/db/temporal`. It is compared with its `equals`, so a value the column rebuilds exactly passes and a value the column changed is refused. The check covers the columns a reducer set in this write. `repair` makes the same check and leaves the row as it was.

Database defaults are not journal state. `write` folds from the stored row, where a default-filled column has its value. `replay` folds from nothing, where that column is `undefined`. That is why such columns are optional in the `.on` row type unless a create sets them. The rule: a reducer must set every column that any reducer later reads. In a `.create` result, a key set to `undefined` is stripped and the default applies. `verify` compares only the columns reducers set.

Every schema the journal takes is a Standard Schema: zod, valibot, arktype or a hand-written `~standard` object. Command input and a command's `meta` are parsed async (`parseAsync`). Everything else is parsed sync (`parse`): the event constructor, `write`'s event data and `meta`, replay and upcasters; an async schema there returns `AsyncSchema`. `initJournal()` without `meta` accepts a plain object and records `{}`.

`write` parses every event's data with its schema, even for a hand-built `{ type, data }`. The schema must accept its own stored output unchanged, because replay parses stored data again; otherwise `write` throws `UNSTABLE_SCHEMA`. The same rule applies to `meta`. An optional key holding `undefined` in event data is not stored: JSON drops it, so the stored event, the reducers and replay all see the key as absent. The check allows this, because absent and `undefined` read the same way. Leaving the key out is the same thing.

An error about one entity's row or history is a `JournalError` with a `code`. Match on the code, never on the message. The message names the entity kind and id, adds the event type and version when the journal knows them, and ends with the next step.

The codes, the usual cause of each and what to do are in one table: [agent guide, Errors](agent-guide.md#errors).

A wrong definition is a `JournalError` with `BAD_DEFINITION`, and a misuse at run time (a bad argument, two operations at once on one transaction, a hook that calls `next` twice) is one with `BAD_ARGUMENT`. A broken internal check is a `FailureError` from `@arki/failure` with code `ARKI_FAILURE_E008`: a bug in the journal, so report it. Input, event data or `meta` that fails its schema returns `InvalidInput` from `@arki/failure`, with `data.issues`. An async schema in a sync call returns `AsyncSchema`; a throwing validator returns `ValidatorDefect`. Event constructors return these failures too; `write` accepts them in its event array and rolls back before appending anything. An unexpected exception from a command handler, `authorize` or an execution hook becomes `TransactionDefect` with the original private `cause`; the transaction rolls back before it is returned. This includes an awaited `write` callback, reducer or projection inside a command. Direct low-level operations still expose their documented exception contract.

### Upgrading command and durable job outcomes

ID generation uses secure Web Crypto and preserves the existing prefixes and 24-character bodies. `jobId()`, `write`, `adopt`, `drain`, job operation verbs and outgoing webhook subscribe/dispatch/replay can return the original `IdGenerationFailure` from `@arki/contracts`. Check it with `isFailure` before using the success value. Command and workflow runners include these definitions in `COMMAND_FAILURES`; a refused write rolls back its savepoint and a refused claim never leases or acknowledges a job.

Handle `CommandFailure` as part of a runner's inferred result. Receipt key mismatches now return `CommandConflict`; remove exception catches that translate `JournalError` `CONFLICT` around `journal.run`. Declared RPC error maps must include `COMMAND_FAILURES` (spread the definitions into `errorMap`), alongside the command's domain failures. Authorization still runs before every receipt replay, and a refusal or callback defect never creates a receipt.

Workflow step timeouts persist canonical `Deadline` failures. The command transaction owner normalizes unexpected handler, authorize and hook exceptions as `TransactionDefect`; effect and workflow body exceptions become `UnexpectedDefect`. Its original exception is a private `cause`, excluded from persisted JSON and client responses. A throw in an effect or a step is retried by its `retry`, or else by the default (8 tries, 1 s up to 5 minutes), the same rule as `@arki/queue`. The `while` of a `retry` sees the exception itself, not the defect. A returned failure is final, unless that `while` accepts it. A raw queue `JobRunner.run` returns its outcome; a returned failure goes to `retryDelay` unchanged and never acknowledges the job as successful.

Every command uses the existing single-attempt database transaction boundary, including root databases and nested savepoints. It returns canonical database rejection, unavailability, cancellation and uncertain-COMMIT failures without retry. A failed rollback is a defect with the driver error and refused value as private evidence, never a reported refusal. A lost COMMIT acknowledgment is uncertain: reconcile or repeat the same scoped receipt key, rather than claiming the write rolled back or retrying without a receipt.

Durable workflows resume their pinned name and version, with persisted step identities, waits and cancellation. Keep old definitions registered until their runs finish. Missing or structurally incompatible code leaves the run unchanged and persists `WorkflowStranded` (`journal.workflow_stranded`) with its run id, version and reason. Restore the pinned code before an operator retries the dead job. A graph hash only checks structure: changing handler semantics requires a new version even when node names stay the same. External effects are at least once; pass `ctx.key` or `jobId` to the external service as its idempotency key.

### Rejected rules

A rule of the app that rejects a request returns a failure from `@arki/failure`. The journal has four, each with `{ detail }`, the message written for the client: `CommandNotFound` (`journal.not_found`, 404), `CommandInvalid` (`journal.invalid`, 400), `CommandForbidden` (`journal.forbidden`, 403) and `CommandConflict` (`journal.conflict`, 409). An app may return its own `defineFailure` values too. A command handler, its `authorize` and an `events` function can return one. The command's transaction rolls back exactly as for a throw, and `journal.run` returns the same failure instance; its type is inferred from the handler. A child's failure comes back from `context.run` as a value: its savepoint is already rolled back, and the parent returns it on. Once a write's `events` or a child command returned a failure, the command is doomed: it must end with a failure, that one or another. A handler that still returns a success is missing an `if (isFailure(x)) return x;`, so the run returns `TransactionDefect` with a private `JournalError` `IGNORED_FAILURE` cause, which names the write or child and the failure code, and nothing commits. An ignored refusal never commits the rest of the command. An effect whose `ctx.run` returned a failure it did not accept, and that still returns a success, fails its job with that failure: dead after one try by default, not retried, because a retry would run again the commands that did commit. A failure is never stored as an idempotency receipt, so a repeat runs again. It is not a `JournalError`: a `JournalError` is the library's own failure, a command failure is the app saying no.

A handler that meets a refusal and still has a good answer says so with `accept(result)`, on the command context and on a workflow step's context. Check the value first, then accept it. `accept` lifts only this command's own check: a refused child's savepoint stays rolled back, and the fallback's own refusals are tracked too. It returns nothing and commits nothing by itself: a handler that accepts a failure and then returns it still rolls back. Every refusal is tracked by identity, once per return: two refusals with the same code need two `accept` calls, and so does the same object returned twice. Accepting one and ignoring another is still `IGNORED_FAILURE`. An accepted success is stored as the idempotency receipt like any success. `accept` throws `JournalError` `INVALID_ACCEPT` for a value no `write` or `run` of this handler returned (hand-built, from a helper, a copy, or one only the parent received), for a second call on one return, for a call after the handler finished, and for a value that is not a failure. A parent may accept a failure its child passed up, and a child's `authorize` refusal, since both come back from `run` as the same instance.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const placeOrder = j.command('placeOrder', orderInput, { writes: [OrderPlaced] }, async (input, { write, run, accept }) => {
  await write(order, input.orderId, () => [OrderPlaced({ customerId: input.customerId, total: input.total })]);
  const stock = await run(reserveStock, input.line);
  if (OutOfStock.is(stock)) {
    accept(stock); // the child's savepoint is already rolled back; only this command's check is lifted
    const backorder = await run(placeBackorder, { orderId: input.orderId, sku: stock.data.sku, qty: stock.data.short });
    if (isFailure(backorder)) return backorder;
    return { status: 'backordered' as const };
  }
  if (isFailure(stock)) return stock; // any other refusal still refuses the order
  return { status: 'reserved' as const, reservationId: stock.reservationId };
});
// Inferred: { status: 'backordered' } | { status: 'reserved'; reservationId: ... } | the other failures. No 'stock.out'.
```

An oRPC app maps it once, with `@arki/journal/orpc`. `@orpc/server` is an optional peer. The core entry never imports it.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
// src/core/orpc.ts
import { commandErrors } from '@arki/journal/orpc';

// After the app's own error middleware, so a rejected rule is already an `ORPCError` when that one sees it.
export const publicProcedure = os.use(appErrors).use(commandErrors());
```

`commandErrors()` answers a failure, thrown or returned by the procedure, with the `ORPCError` of its code, status, message and data, and a `JournalError` with code `CONFLICT` with a 409 that asks the client to try again. The `TransactionDefect` that `journal.run` returns for such a conflict gets the same 409. Every other error passes unchanged. `toORPCError(error)` is the same mapping as a function. A procedure with an output schema, and every contract-first one, hands the command's result to `orThrowCommand(result, errors)` from `@arki/journal/orpc`. The contract lists its business failures with `errorMap(OrderRefused, ...)`, and the client gets them typed. The journal's own failures (`CommandFailure`: bad input, a lost race, a failed transaction) need no listing: they answer through `toORPCError`. `orThrowRpc(result, errors)` from `@arki/failure/orpc` is the stricter form, for a contract that lists every failure. A host without oRPC reads the failure's `status`, or matches it with `CommandNotFound.is(result)` and the like. The codes and their HTTP meaning are in the [agent guide](agent-guide.md#rejected-rules).

Other verbs: `replay(db, entity, id, { throughVersion })` (returns the reducer-shaped row), `verify(db, entity, id)`, `repair(db, entity, id)`, `rerun(db, projection, { after, batchSize })`, `drain(db, { batchSize, signal })`. `drain` and `worker` take the root database (`RootDb`), never a transaction: effects must run after commit. Lease and retry times use the database clock.

### Changing reducers later

`replay`, `verify` and `repair` use today's reducers and today's event schemas. They do not remember the code that ran when the event was written.

So changing how an existing event is reduced changes what `repair` writes for existing rows. `verify` will report those rows as drifted.

For a new meaning, add a new event type. Leave the old reducer as it is.

### Changing events later

Adding an optional field, or one with a default, is safe. Old rows still parse.

For any other change to an event's data, such as a rename, a new required field, or a new structure, keep the old schema and add an upcaster:

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
const NoteSetV1 = z.object({ text: z.string() });

const NoteSet = j.event('NoteSet', z.object({ note: z.string(), by: z.string() }), {
  upcasters: [{ from: NoteSetV1, up: v1 => ({ note: v1.text, by: 'unknown' }) }],
});
```

Each upcaster lifts data one version up. `upcasters[0]` takes version 1 to 2, the next takes 2 to 3, and so on. The event's version is one more than the number of upcasters. New rows store it in `schema_version`, and old rows keep the version they were written at.

Every reader goes through the same decoder: `replay`, `verify`, `repair`, `forget`, `rerun`, async projections, effects and taps. It parses an old row with each step's `from` schema, calls `up`, and parses the result with the current schema. Each `up` gets the typed output of its own `from`. Readers only ever see the current shape. The stored row is never rewritten, except by `forget`, which stores the erased form at the current version.

The rules:

- Append a step for each change. Never edit or remove a step, because rows at that version still exist.
- An upcaster is a pure function of the old data. It must not read the clock, the database or the row.
- A row from a newer release than the reader is `REPLAY_FAILED`, so old code never guesses at a new shape. Deploy readers before the first write of a new version if old and new code run side by side.
- A row that does not fit its version's schema, or an upcaster that throws, is `REPLAY_FAILED` and names the version.

### Async projections

A projection runs inline by default: inside the write's transaction, so the read model is exact. A slow or large one can run later instead: `j.projection('leaderboard', game, handlers, { lane: 'async' })`. The write then only wakes the worker. The worker, after every drain pass, gives each async projection one batch: it locks the projection's row in `journal_cursors`, scans the next `batchSize` events in commit order, applies the matching ones on that same transaction, and moves the cursor to the last event scanned. Progress and the read model's writes commit together, so a crash cannot apply a batch twice or skip one. The cursor counts every event, matching or not, so `journal.cursors(db)` reports an honest answer: each cursor's `position` in the log (the built-in log writes a seq as text), `behind` while newer events exist, and `distance` in seqs. `behind: false` means caught up. A projection whose batch throws is skipped that pass and tried again next pass; the others go on.

`journal.catchUp(db, { batchSize })` runs one batch per async projection by hand, for tests and scripts. `journal.reset(db, projection, async tx => { await tx.delete(table) })` empties the read model and rewinds the cursor in one transaction, with the cursor locked first, so no batch lands in between. To rebuild with no downtime, deploy the projection under a new name into a new table, wait until it is no longer `behind`, switch reads, then drop the old one. `rerun` is for inline projections only. `forget` locks every async cursor before it rewrites, so a batch in flight cannot commit erased data after it.
