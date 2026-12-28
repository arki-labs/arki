# In a Dot feature: `repos()`, `transactions()`, `reader()`

Use the database inside a Dot feature (Dot is the arki app framework, package `@arki/dot`).

Contents:

  - [`repos(factories)` — repositories built once](#reposfactories--repositories-built-once)
  - [Transactions: `repos.withTx(tx)`](#transactions-reposwithtxtx)
  - [`transactions()` — a usecase may open a transaction, never run SQL](#transactions--a-usecase-may-open-a-transaction-never-run-sql)
  - [Transactional procedures in a feature](#transactional-procedures-in-a-feature)
  - [Journal-backed features](#journal-backed-features)
  - [Cross-feature reads: `reader(repo, methods)`](#cross-feature-reads-readerrepo-methods)
  - [Testing with repos](#testing-with-repos)
  - [Locks: use `@arki/lock`](#locks-use-arkilock)


All of these live in `@arki/db/dot` and return plain units. In a
`defineFeature` chain, `.infra(...)` makes them private to the feature.

### `repos(factories)` — repositories built once

```ts skip="a Dot feature split across files (feature.ts, usecases, entrypoints): not converted yet, it needs a Dot app in the docs fixture"
// features/highlights/infra/repository.ts
export const repository = repos({
  highlights: (db: Database) => new HighlightRepository(db), // Database = Db | Transaction
  collections: createCollectionRepository,
});

// features/highlights/feature.ts
export const core = defineFeature('highlights')
  .needs({ db: entrypointOnly(database.provides.db) })
  .infra(repository)
  .usecases(({ repos }) => ({ list: (itemId: ItemId) => repos.highlights.listByItem(itemId) }));
```

- **One set per boot.** The factories run once, when the app boots, bound to
  the database pool. No `createXRepository(context.db)` per request.
- **The database is explicit.** The store needs `db` unbound; the feature
  names it in `.needs()`. With two databases
  (`rename(db(...), { db: 'reportsDb' })`), `.needs({ db: reports.provides.reportsDb })`
  binds the store to that one; nothing is picked by the name `db` behind your
  back. The feature's `db` must be a type the factories accept, and all
  factories must take the same type — both are compile errors (`.infra()`
  and `repos()`), and the first is a runtime error too. `entrypointOnly`
  keeps `db` out of the usecases' deps: entrypoints open transactions,
  usecases take `tx`.
- **`txRepos(factories)`** is the same store for a scope that owns its
  transactions: the published `repos` has `withTx(tx)` only, so
  `repos.highlights` is a compile error and every query runs inside a
  transaction an entrypoint opened.
- **Private by default.** The feature's handlers and usecases see `repos`;
  other features do not. `dot explain` draws
  `highlights → highlights/repos → database`.
- **`withTx` is reserved** (compile error, and `ARKI_DB_PLUGIN_E002` at runtime):
  it is the rebinding helper below.

### Transactions: `repos.withTx(tx)`

```ts skip="a Dot feature split across files (feature.ts, usecases, entrypoints): not converted yet, it needs a Dot app in the docs fixture"
await db.transaction(async tx => {
  const r = repos.withTx(tx); // the same repositories, bound to tx
  await r.highlights.add(itemId);
  await r.collections.attach(collectionId, itemId);
});
```

`withTx` builds a fresh set on every call (one small object per repository),
so call it once per transaction and keep the result. For a nested
transaction (a savepoint), call `repos.withTx(inner)` on the original set
again — the set `withTx` returns has no `withTx` of its own. Forgetting
`withTx` inside a transaction reads through the pool, exactly like
forgetting to pass `tx` by hand today.

### `transactions()` — a usecase may open a transaction, never run SQL

```ts skip="a Dot feature split across files (feature.ts, usecases, entrypoints): not converted yet, it needs a Dot app in the docs fixture"
// features/digest/feature.ts
const digestDeps = defineFeature('digest')
  .needs({ db: entrypointOnly(database.provides.db) })
  .infra(store, transactions(database.provides.db)); // bound to the feature's handle; types read off it

// features/digest/usecases/compile.ts
export const compile =
  ({ transaction, compiler }: Pick<Deps, 'transaction' | 'compiler'>) =>
  (plan: DigestPlan) =>
    transaction(tx => compiler.store(tx, plan)); // tx is the database's own transaction type
```

- **One function, nothing else.** The unit publishes `transaction(fn)`:
  `fn` runs inside one transaction of the feature's `db`, committed on ordinary values and rolled back on returned failures or thrown errors. No query builder and no `db`
  leave the unit, so with `db` entrypoint-only a usecase can open a
  transaction and hand its `tx` on, but never run raw SQL.
- **`db` is the feature's handle.** `transactions(database.provides.db)` is
  bound to that handle, key and provider included; the feature must declare
  the same one in `.needs()`. Another database's handle, or no `db` need at
  all, is refused (compile error, runtime error).
- **The `tx` type is read off the database** (`TxOf<Db>`), so
  `repos.withTx(tx)` and a child's `store(tx, …)` take it with no cast.

### Transactional procedures in a feature

Usecases are built once at boot, so they capture the pool-bound repositories.
A middleware cannot rebind them. The pattern that works: mount the repository
unit under another name, and let a transaction-aware usecase take the scope
per call.

```ts skip="a Dot feature split across files (feature.ts, usecases, entrypoints): not converted yet, it needs a Dot app in the docs fixture"
// feature.ts
const accountsDeps = defineFeature('accounts')
  .needs({ db: database.provides.db })
  .infra(rename(repository, { repos: 'repositories' })); // the pool-bound source keeps its own name
export type Deps = DepsOf<typeof accountsDeps>;
export type AccountsTx = TransactionScopeOf<typeof transact>; // { tx, repos, '~arkiTransaction' }, inferred
export const accountsLogic = accountsDeps.usecases({ transfer: () => transfer, balance });
export const rpcImplementer = implement(accountsRpcContract, transactionalProcedureConfig).with(accountsLogic);

// entrypoints/transact.ts — declared once per feature
export const transact = transactionalProcedure((ctx: Pick<Deps, 'db' | 'repositories'>) => ctx.db, {
  retries: 3,
  repos: ctx => ctx.repositories,
});

// usecases/transfer.ts
export async function transfer({ repos }: AccountsTx, input: TransferInput) {
  await repos.accounts.add(input.from, -input.cents); // already bound to this call's tx
  await repos.accounts.add(input.to, input.cents);
}

// entrypoints/procedures.ts — the procedure still only calls a usecase
export const accountsProcedures = (impl: typeof rpcImplementer) => ({
  transfer: impl.transfer.use(transact).handler(({ context, input }) => context.usecases.transfer(context, input)),
});
```

- `repositories` (pool) and `repos` (bound to `tx`) never share a name, so
  oRPC's own context check holds without a cast.
- Plain reads keep using `repositories`, bound at boot.
- Tests replace the source like any infra key: `.override({ repositories: fake })`.

### Journal-backed features

Repositories are the read side; events are written with `write`. Create the
journal with the app's database, so the `tx` a command receives is the app's
transaction type, one the repositories accept:

```ts skip="a fragment of a journal-backed oRPC procedure; @arki/journal is not a dependency of this package"
const j = initJournal({ tables, meta, db: database.provides.db });
const deposit = j.command('deposit', input, { writes: [Deposited] }, async (data, { write, tx }) => {
  const limit = await repos.withTx(tx).limits.forAccount(data.accountId); // reads see this command's writes
  return write(account, data.accountId, row => /* events */ []);
});
```

With plain `initJournal({ tables, meta })`, `tx` is the journal's structural
`DbHandle`, and `repos.withTx(tx)` does not compile.

### Cross-feature reads: `reader(repo, methods)`

Hand other features a few bound methods, not the whole repository:

```ts skip="a Dot feature split across files (feature.ts, usecases, entrypoints): not converted yet, it needs a Dot app in the docs fixture"
.provides({ storyReader: ({ repos }) => reader(repos.stories, ['get', 'listByUser']) })
// another feature: .needs({ stories: story.provides.storyReader }) → context.stories.get(id)
```

Why bound: `{ get: repos.stories.get }` copies a class method off its object,
and the first `this.db` inside it throws. `reader()` binds each method
(`ARKI_DB_PLUGIN_E003` for a name that is not a method).

### Testing with repos

`feature.override({ repos })` replaces the whole set — a half-faked set does
not compile, on purpose: it would hide which queries really ran. Two fakes
that type-check:

1. **Real instances with spies.** Boot the app on PGlite and
   `vi.spyOn(app.services['highlights.repos'].highlights, 'listByItem')`.
2. **A full fixture whose unused methods throw.** A class repository has
   private fields, so an object literal cannot pose as it; a subclass can:

   ```ts skip="a Dot feature split across files (feature.ts, usecases, entrypoints): not converted yet, it needs a Dot app in the docs fixture"
   const unused = async (): Promise<never> => {
     throw new Error('not used by this test');
   };
   class FakeHighlights extends HighlightRepository {
     override add = unused;
     override listByItem = async () => [fixture];
   }
   const set = { highlights: new FakeHighlights(pgliteDb), collections: fakeCollections };
   feature.override({ repos: { ...set, withTx: () => set } });
   ```

A PGlite database is not the app's node-postgres type, so it cannot stand in
for `database.provides.db` in a typed `fake(...)`; boot the app on the
`pglite` driver instead.

### Locks: use `@arki/lock`

Locks live in [`@arki/lock`](https://www.npmjs.com/package/@arki/lock). For one replica at a time on
this database, mount `locks({ namespace, needs: { db: database.provides.db },
store: ({ db }) => pgSession(db) })` from `@arki/lock/dot` and give a schedule
`lock: true`. Moving from the removed `advisoryLocks()`: pass
`pgSession(db, { legacyKeys: true })` so the key hash stays
`hashtext('<namespace>:<key>')` and old and new replicas exclude each other
during the deploy.
