# Effects, the worker and taps

Run work after a commit: effects, the worker that runs them, and taps.

Contents:

  - [When a job runs](#when-a-job-runs)
- [The worker](#the-worker)
- [Taps and the wake channel](#taps-and-the-wake-channel)


An effect runs after the commit, at least once, from a row in `journal_jobs`. An effect reaches out: a mail, a webhook, a provider. A handler gets the event and a context: `(e, { jobId, signal, db })`.

- `jobId` stays the same across retries. Pass it on as an idempotency key.
- `signal` is the `signal` given to `drain`.
- `db` is the root database given to `drain` or `worker`: the same object. Use it to read committed rows. The effect needs no closure for the database.
- There is no `run`. An event that must run a command starts a task or a workflow. See [Where commands run from](commands.md#where-commands-run-from).

An effect that needs a service (a mailer, an in-process emitter) lists it. The list is the third argument:

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
export const orderMail = j.effect(
  'order-mail',
  order,
  { mailer: need<Mailer>() },
  {
    OrderPaid: (e, { jobId, mailer }) =>
      mailer.send({ template: 'order-paid', orderId: e.entityId, idempotencyKey: jobId }),
  },
);

export const journal = j.compose({ effects: [orderMail], services: { mailer } });
```

- `need<Mailer>()` comes from `@arki/journal`. It is a marker: it holds the type and no value. In a Dot feature, `needsOf((_: Deps) => ['mailer'])` makes the same record with the type read from the feature (see [A `defineFeature` feature](dot.md#a-definefeature-feature)).
- Each handler gets the service in its context, under the name of the need, with its type.
- The app gives the real services once, in `services`. Every need of every listed effect must be there. A missing one is a compile error, and `compose` throws: `journal: effect "order-mail" needs "mailer", but no service with that name was given; ...`.
- Two effects that use the same name get the same service.
- A need cannot be named `jobId`, `signal`, `db` or `run`. `j.effect` throws.
- An effect that needs nothing has three arguments: `j.effect(name, entity, on)`.

`db` has the library's `RootDb` type unless the app names its own database type once: `initJournal.db<AppDb>().create({ tables, meta })`. Then `ctx.db.query.orders` is typed, and `drain` and `worker` need an `AppDb`. They still refuse a transaction. With `.tx<AppTx>()` they also need a database that opens `AppTx` transactions, because effects run commands on it. The app's own Drizzle database does. `.tx<AppTx>()` and `.db<AppDb>()` are both optional type-only steps and chain in either order: `initJournal.tx<AppTx>().db<AppDb>().create({ tables, meta })`.

### When a job runs

An effect can carry a schedule: `j.effect('receipt', order, handlers).withSchedule({ priority: 10 })`. `priority` (an integer, default 0): among due jobs the higher one is claimed first. It is strict, so a steady stream of high-priority jobs can starve lower ones; use a few levels, not a score. `delaySeconds`: the job is due that long after the write's transaction started (Postgres `now()`), so a long transaction uses part of the delay before commit. `runAt: event => Date`: the job is due at the time the event names, from the app's clock; a time in the past is due at once. Give `delaySeconds` or `runAt`, not both. `priority` may also be a function of the event, `priority: event => number`, so each job gets its own on the same scale; workflows use it so each run's jobs carry that run's `priority`. A value outside 32 bits throws `BAD_DEFINITION` when that job is written. `when: event => boolean`: the write makes a job only for the events where it returns true, so `withSchedule({ when: e => e.data.total > 10_000 })` queues nothing for small orders. The default is every event of the effect's types. `retry`: a `Backoff` from `@arki/resilience` (re-exported here as `backoff`), the same retry schedule queue jobs and resilience policies take. It says how long a failed job waits before its next try, and when it is dead instead: `withSchedule({ retry: backoff.exponential({ base: 5_000 }).upTo(3).while(error => error instanceof SmtpError) })`. The default is `backoff.exponential({ base: 1000, max: 300_000, jitter: 0.25 }).upTo(7)`: 8 tries, doubling from 1 s to at most 5 minutes. A throw is retried by the effect's `retry`, or by this default. `lastError` records the throw as `UnexpectedDefect`, but the `while` gets the error the handler threw, as is. Retries keep their priority. A handler may also return a failure from `@arki/failure` for an expected outcome, such as a declined card: the job is then dead after one try, because another try would repeat it. It runs again only when the `while` accepts that failure, as in `.while(reason => isFailure(reason) && reason.code === 'db.timeout')`. Its `lastError` is the failure as JSON: code, message, status and data. A bad value throws `BAD_DEFINITION` where the schedule is declared.

## The worker

`journal.worker(db, { pollMs, batchSize })` is a loop around `drain`. When a pass finds no job it sleeps `pollMs` (1000 by default).

- A pass claims one job at a time, right before it runs it, up to `batchSize` jobs. So each job's lease (`leaseSeconds`, default 60) covers its own work only, and a slow job cannot let the lease of a later one run out. A job queued during the pass can run in the same pass.
- While an effect runs, the worker renews its lease every half lease, under its own token. A long effect is safe for as long as its worker is alive. If the renewal finds the lease gone (the worker stalled past a whole lease and another worker reclaimed the job), the effect's `ctx.signal` aborts so it can stop, and its result is not acknowledged: the other worker owns the job now. An effect that does external work should still pass `jobId` on as an idempotency key, because the stall can happen between the work and the ack.
- `stop()` aborts the running effect's `ctx.signal`, claims no further job, and resolves when that effect returns. An effect that does long work should pass `ctx.signal` on (for example to `fetch`) so shutdown does not wait for it.
- Give `drain` or `worker` a `jobs` runner and it claims queue rows too, from the same table, under the same lease, renewal and fenced ack. See [Queue jobs in the jobs table](operations.md#queue-jobs-in-the-jobs-table). Without `jobs` it claims effect rows only, as before.
- `drain` and the worker never claim a job whose effect this journal does not have. During a rolling deploy an older worker may still have it. After the deploy, `journal.strandedJobs(db)` lists what is left, counted per effect name (see [Operating the jobs](operations.md#operating-the-jobs) for the shape). A non-empty list means an effect was renamed or removed while it had jobs: bring it back under its old name until the count is zero, or delete those rows on purpose.

A wake ends the sleep, so an effect does not wait for the next poll:

- `journal.run(db, ...)` on the root database wakes by itself. The library committed the transaction, so it knows when. It wakes only when the command queued a job.
- With your own transaction (`journal.run(tx, ...)` or `journal.write(tx, ...)`) nothing wakes. The library cannot see your commit. Call `journal.wake()` after you commit.
- `journal.wake()` wakes every running worker this journal started in this process. `worker.wake()` wakes one worker. With no running worker a wake does nothing.
- A wake that arrives while a pass is running is not lost: one more pass runs right after. Many wakes make one extra pass.
- The wake works inside one process only. Other processes pick jobs up by polling.

```ts skip="fragment: part of an app (schema, features, journal root), not a standalone module"
await db.transaction(async tx => {
  await journal.run(tx, payOrder, input, meta);
  await tx.insert(auditLog).values(entry);
});
journal.wake(); // after the commit
```

## Taps and the wake channel

Every commit that recorded events notifies a Postgres channel, `journal.wakeChannel` (`journal_wake`, or `<schema>_journal_wake` for tables in a schema), with the seq range as JSON: `{ "from": 12, "to": 14 }`. Postgres delivers `NOTIFY` at commit, so a listener hears exactly the commits that happened, in every process, including commits of transactions the caller manages, where `journal.wake()` cannot help. The payload is small and bounded; a listener loads what it needs by seq.

A worker hears it through `listen`: `journal.worker(db, { listen })`, where `listen` is `onMessage => unlisten`. `LISTEN` needs a dedicated connection. With a `pg` pool, use `listenOnPool(db.$client, journal.wakeChannel)` from `@arki/db/pg`: it borrows one client for as long as the worker runs, replaces it when the connection drops, and closes it on `stop()`. When `DB_URL` goes through a pooler (Neon, Supabase), pass `services.sessionPool` from the `db()` plugin instead of `db.$client`: through the pooler, `LISTEN` hears nothing ([Hosted Postgres](https://www.npmjs.com/package/@arki/db)). With PGlite, `onMessage => client.listen(journal.wakeChannel, onMessage)`. `LISTEN` hears only what is sent after it ran, and a connection can drop, so the worker keeps polling (`pollMs`); the channel makes it prompt, not correct. A `listen` that cannot start returns its failure (`listenOnPool`: `db.listen_unavailable`): `worker.start()` resolves to it and the worker stays stopped, so a later `start()` tries again. In Dot, `journalWorker()` returns it from `start`, so the app's start fails with it. A listening worker drains at once on every commit.

Taps or live queries? A tap reacts to an event in this process, after commit: a metric, a cache, a push to this process's subscribers. A page that shows the current rows of a table wants `@arki/live` instead: a statement trigger publishes every commit to the table, whether a command, a repository, raw SQL or a worker made it, so it needs no tap.

A tap is a handler that fires from that channel: in-process, after commit, lossy. No job row, no retry, no order promised across entities. `j.tap('live-orders', order, { OrderPlaced: (e, { db }) => hub.publish(e) })`, with needs like an effect: `j.tap(name, entity, { hub: need<Hub>() }, handlers)`, given in `compose({ taps, services })`. It fires in every process whose worker listens, for every event in the announced range that it names, in seq order, with the root database and no `run`: a tap may not issue commands, because a lost notification must never mean lost writes. An error in a tap is logged and swallowed; the command already committed. Taps are not wrapped by effect hooks. A journal with taps refuses a worker without `listen`, unless `{ taps: false }` says that worker runs jobs only and another process listens. For a live page, a cache, a metric. For work that must happen, write an effect.
