# Transactional procedures: `transactionalProcedure`

Transactions in oRPC, retries, guarantees, ambiguous commits and the lint rule.

Contents:

  - [Serializable retry outside oRPC: `runTransaction`](#serializable-retry-outside-orpc-runtransaction)
  - [What is retried](#what-is-retried)
  - [Guarantees](#guarantees)
  - [Ambiguous commits and receipts](#ambiguous-commits-and-receipts)
  - [Lint: `db/no-effects-in-transaction`](#lint-dbno-effects-in-transaction)

Blocks that import `./fixture.ts` use [the docs fixture](examples/fixture.ts): a small schema (users, posts, stories, accounts, orders, invoices) on an in-memory PGlite database, seeded with a few rows. In your app those names come from your own tables, relations and database files.


One oRPC middleware makes a contract-first procedure one SERIALIZABLE
transaction. Per call it opens the transaction, binds the repositories to it
(`withTx(tx)`, once per attempt) and runs the handler. When PostgreSQL aborts
the transaction with `40001` or `40P01`, it runs the handler again in a fresh
transaction. The handler cannot forget the transaction: it never sees the pool.

```ts run
import { call, implement } from '@orpc/server';

import { transactionalProcedure, transactionalProcedureConfig } from '@arki/db/orpc';

import { balance, contract, db, moveMoney, repositories } from './fixture.ts';

const transact = transactionalProcedure(db, { repos: () => repositories, retries: 3 });

export const transfer = implement(contract, transactionalProcedureConfig)
  .transfer.use(transact) // always the last `.use()`
  .handler(({ context: { repos }, input }) => moveMoney(repos, input));

await call(transfer, { from: 'acc_ada', to: 'acc_grace', cents: 950 }); // one margherita, paid back
if ((await balance('acc_grace')) !== 1050) throw new Error('the transfer did not commit');
```

Declare `transactionErrorMap` on the contract: `oc.errors(transactionErrorMap)`.
The middleware requires these canonical definitions at compile time. Browser-shared
contracts import `TRANSACTION_FAILURES` from `@arki/db/contract` and declare
`oc.errors(errorMap(...TRANSACTION_FAILURES))` using `@arki/failure/orpc`;
`@arki/db/orpc` remains the native executor convenience entry.

Two rules, both checked on the first call of each procedure (`ARKI_DB_TX_E004`):

- **`transact` is the last `.use()`.** A middleware after it would run again on
  every retry. Put auth, timing and error mapping before it.
- **Pass `transactionalProcedureConfig` to `implement`.** Then the output is
  validated inside the transaction, so a bad output rolls back. Input is still
  validated once, before every middleware, however often the handler reruns.

A stream output is refused (`ARKI_DB_TX_E005`): it would be read after the
transaction closed. A second `transact` on the same call is refused
(`ARKI_DB_TX_E003`). A transaction passed as the root database is refused
(`ARKI_DB_TX_E006`): a nested transaction cannot set its isolation level.

In a Dot feature, see [Transactional procedures in a feature](dot.md#transactional-procedures-in-a-feature).

### Serializable retry outside oRPC: `runTransaction`

Jobs, scripts and journal effects use the same loop without oRPC:

```ts run
import { runTransaction } from '@arki/db/transaction';

import { balance, db, moveMoney, repositories } from './fixture.ts';

const input = { from: 'acc_ada', to: 'acc_grace', cents: 950 }; // one margherita, paid back
const signal = AbortSignal.timeout(10_000);

await runTransaction(db, async (tx, attempt) => moveMoney(repositories.withTx(tx), input), {
  retries: 3, // extra attempts: at most 4 runs
  signal, // stops before the next attempt and during the wait
});
if ((await balance('acc_grace')) !== 1050) throw new Error('the transfer did not commit');
```

`@arki/db/transaction` and `@arki/db/orpc` import no driver. Their combined smoke
passes on Node, Bun, Deno and browser; see [Runtime support](runtimes.md)
for the unresolved Hermes dependency limitation.

### What is retried

- Only SQLSTATE `40001` (serialization failure) and `40P01` (deadlock). The
  nearest `code` in the error's `cause` chain decides, so a Drizzle query error
  defers to the driver error inside it, and an `ORPCError` is always final.
- `retries` counts extra attempts: `3` means at most 4 runs. Default 3, at
  most 10. The wait is about 10, 20, 40 … ms, varied ±25%, never above 250 ms.
  It starts only after the transaction rolled back and released its connection.
- Out of retries: `runTransaction` returns `TransactionConflict` with `data.attempts`,
  `data.sqlState` and the private driver cause. Native oRPC throws the declared
  `db.transaction_conflict` transport error with status 409.
- A returned Failure rolls back and returns the same object. It is never retried,
  including when rollback itself fails; failed rollback returns `TransactionDefect`.
- Known database rejections return `TransactionRejected`; connection failures before
  work finishes return `TransactionUnavailable`; unexpected callback errors return
  `TransactionDefect`; cancellation before COMMIT returns `TransactionCancelled`.
- Once work finishes, a missing acknowledgement, SQLSTATE connection exception or
  server shutdown returns `TransactionCommitUncertain`. Never automatically replay it.

### Guarantees

| Promised                                                             | Not promised                               |
| -------------------------------------------------------------------- | ------------------------------------------ |
| Writes through `tx` and the bound repos commit or roll back together | Pool-bound services, external calls        |
| Each attempt starts at SERIALIZABLE (node-postgres and PGlite)       | Other writers' isolation                   |
| A conflict reruns the whole handler in a fresh transaction           | Middlewares before `transact` do not rerun |
| At most `1 + retries` handler runs per call                          | SQL time: use statement timeouts           |
| The middleware returns only after `COMMIT` succeeded                 | Delivery of the response                   |
| A bad output rolls back (with `transactionalProcedureConfig`)        | —                                          |

- **Effects run per attempt.** A `fetch` in a retried handler runs twice. The
  lint rule below reports it; the runtime does not stop it.
- **PGlite never conflicts.** It has one connection. The retry path is proven
  on real PostgreSQL (a real PostgreSQL test suite).
- **A swallowed SQL error poisons the transaction** (`25P02`). Do not catch a
  database error and carry on inside the handler.

### Ambiguous commits and receipts

When the connection drops around `COMMIT`, nobody knows whether the commit
happened. That error is **not** retried: a retry could apply the work twice.
The client gets a 500. Recovery is an idempotency key and a journal receipt:

```ts skip="a fragment of a journal-backed oRPC procedure; @arki/journal is not a dependency of this package"
.handler(({ context, input }) =>
  journal.run(context.tx, deposit, { id: input.id, amount: input.amount }, meta, {
    // Scope the key: tenant, actor, operation, version, then the client's key (validated, ≤ 256 chars in all).
    idempotencyKey: `${context.tenantId}:${context.actorId}:accounts.deposit:v1:${input.key}`,
  }),
)
```

The command runs as a savepoint of the procedure's transaction, so its events,
jobs and receipt commit or roll back with it. The client repeats the same
logical action with the same key: after a real commit the journal replays the
receipt and writes nothing; after a rollback it runs fresh. The receipted
command must cover every write a replay would repeat. Full recipe:
[`agent-guide.md`](agent-guide.md#ambiguous-commit-recovery).

### Lint: `db/no-effects-in-transaction`

```js skip="fragment: eslint.config.js of the app, which defines baseConfig"
// eslint.config.js (needs typed linting: parserOptions.projectService)
import db from '@arki/db/eslint';

export default [...baseConfig, db.configs.recommended];
```

It reports, inside a function whose parameter carries the transaction scope
(a usecase taking `TransactionScopeOf<typeof transact>`) or whose `context`
does (a handler after `.use(transact)`), and in every callback nested there:
the global `fetch` (also via `globalThis`, an alias or destructuring), BullMQ
`Queue#add` / `#addBulk`, `@arki/queue` `trigger()` / `enqueue()`, and any
`.effect()`. Without type information it throws instead of passing silently.

Blind spots, by design: dynamic member names, values typed as a plain object
type, helper functions whose parameters do not carry the scope, and SDK
wrappers (`stripe.checkout.sessions.create()` is only a method). Review the
usecases a transaction calls before you adopt it.
