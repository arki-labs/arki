# Feature-owned schema composition

Split tables and relations by feature, and write across features in one transaction.

Contents:

  - [Relations split by feature: `mergeRelations`](#relations-split-by-feature-mergerelations)
  - [Cross-feature transactions: `createUnitOfWork`](#cross-feature-transactions-createunitofwork)

Blocks that import `./fixture.ts` use [the docs fixture](examples/fixture.ts): a small schema (users, posts, stories, accounts, orders, invoices) on an in-memory PGlite database, seeded with a few rows. In your app those names come from your own tables, relations and database files.


The schema has a different lifetime than runtime services: `drizzle-kit`
imports tables statically, and `Db = typeof db` must exist before any DOT
unit runs. Schema is therefore **module-composed, never runtime-contributed**.
The layout:

```text
features/orders/tables.ts   — LEAF: pgTable/pgEnum definitions; imports nothing from core/
core/schema.ts              — composeSchema(ordersTables, billingTables, …)
core/relations.ts           — defineRelations(schema, …) — one app-level file, NOT sharded
core/db.ts                  — type only: Db = ReturnType<typeof buildDb>['db']
```

```ts run
import { composeSchema } from '@arki/db';

import { billingTables, orderItems, orders, orderStatusEnum } from './fixture.ts';

// Each feature exports a named record from its tables.ts leaf:
export const ordersTables = { orders, orderItems, orderStatusEnum };

// The app composes — a typed identity: runtime is Object.assign, the type
// is the exact intersection. A duplicate table key is a COMPILE error
// (the parameter type collapses to a named error object) AND a runtime
// `DB_COMPOSITION_E001`, so drizzle sees a plain, collision-free object.
export const schema = composeSchema(ordersTables, billingTables);

if (schema.orders !== orders || schema.invoices !== billingTables.invoices) throw new Error('a table is missing');
```

Point `drizzle-kit` at the leaves — no aggregation entrypoint needed, and
enums are scanned per file (no aliased re-export tricks):

```ts
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/features/**/tables.ts'],
  // …
});
```

The layering rule that keeps the module graph a DAG: `tables.ts` imports
nothing from `core/`; `core/schema.ts` imports only leaves; feature code
imports its own leaves plus the app's unit factory.

### Relations split by feature: `mergeRelations`

`defineRelationsPart` returns config only for the tables its callback names, and
`{ ...a, ...b }` replaces a whole table entry, so two parts that add relations to
the same table silently lose keys. `mergeRelations` merges per table instead. The
same `(table, relation key)` in two parts throws `DB_COMPOSITION_E004`. The result
type is the per-table merge, so `drizzle({ relations })` and
`db.query.X.findMany({ with })` infer as with one big `defineRelations`.

```ts
import { defineRelationsPart, mergeRelations } from '@arki/db/orm';

import { schema } from './fixture.ts';

// features/posts/relations.ts: each feature declares only what it owns.
export const postsRelations = defineRelationsPart(schema, r => ({
  posts: { author: r.one.users({ from: r.posts.userId, to: r.users.id }) },
}));
export const storiesRelations = defineRelationsPart(schema, r => ({
  stories: { author: r.one.users({ from: r.stories.userId, to: r.users.id }) },
}));

// core/relations.ts: the base part registers every table with `{}`.
export const relations = mergeRelations(defineRelationsPart(schema), postsRelations, storiesRelations);
export type Relations = typeof relations;
```

### Cross-feature transactions: `createUnitOfWork`

Feature services built at boot capture the singleton `db` — calling them
inside a transaction would silently escape it. Cross-feature writes go
through a typed unit of work instead:

```ts run
import { createUnitOfWork } from '@arki/db';

import { createBillingTx, createOrdersTx, db } from './fixture.ts';

// Feature tx factories are STATIC exports: (tx: Database) => scoped repos.
const uow = createUnitOfWork(db, {
  orders: createOrdersTx,
  billing: createBillingTx,
});

await uow(async tx => {
  await tx.orders.create('ord_1');
  await tx.billing.charge(500); // one transaction, both features, inferred types
});

if ((await db.query.invoices.findMany()).length !== 1) throw new Error('the charge did not commit');
```
