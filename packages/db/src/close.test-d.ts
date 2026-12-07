/** `closeDb` takes every pooled database `@arki/db` builds, with no type arguments, and refuses the rest at compile time. */
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { defineRelations } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { expectTypeOf } from 'vitest';

import type { SuccessOf } from '@arki/failure';

import type { initDbRuntimeLocal } from './runtime-local.js';
import { initDb as buildDb } from './builder.js';
import { closeDb } from './close.js';
import { createDb } from './factory.js';
import { createDb as createBunEntryDb, initDb as initBunEntryDb } from './bun.js';
import { initDb as initBunDb, initDbWithOptions as initBunDbWithOptions } from './init.bun.js';
import { initDb, initDbWithOptions } from './init.js';

const records = pgTable('records', { id: text('id').primaryKey() });
const relations = defineRelations({ records });
const url = 'postgres://localhost/db';

expectTypeOf(closeDb).returns.toEqualTypeOf<Promise<void>>();

// node-postgres: every builder in the package, with no type argument at the call.
expectTypeOf(closeDb).toBeCallableWith(initDb(url, { relations }));
expectTypeOf(closeDb).toBeCallableWith(initDbWithOptions({ connectionString: url }, { relations }));
expectTypeOf(closeDb).toBeCallableWith(createDb({ relations, url }));
expectTypeOf(closeDb).toBeCallableWith(buildDb.relations(relations).create({ connectionString: url }).db);
expectTypeOf(closeDb).toBeCallableWith(buildDb.schema({ records }).create({ connectionString: url }).db);

// Bun SQL (the `bun` condition of `./init`).
expectTypeOf(closeDb).toBeCallableWith(initBunDb(url, { relations }));
expectTypeOf(closeDb).toBeCallableWith(initBunDbWithOptions({ connectionString: url }, { relations }));
expectTypeOf(closeDb).toBeCallableWith(initBunEntryDb(url, { relations }));
expectTypeOf(closeDb).toBeCallableWith(createBunEntryDb({ relations }));

// The builder's `db` keeps full Drizzle inference: it is still a `NodePgDatabase` of these relations.
expectTypeOf(buildDb.relations(relations).create({ connectionString: url }).db).toExtend<
  NodePgDatabase<typeof relations>
>();

type LocalDb = SuccessOf<typeof initDbRuntimeLocal<typeof relations>>['db'];
declare const localDb: LocalDb;
declare const bareDb: NodePgDatabase<typeof relations>;

// PGlite has no `end()`: it closes through the `close` that `initDbRuntimeLocal` returns.
// @ts-expect-error PGlite's `$client` has `close()`, not `end()`
void closeDb(localDb);
// A database with no pool on its type (a transaction handle, a hand-typed `NodePgDatabase`) is refused.
// @ts-expect-error no `$client` on the type
void closeDb(bareDb);
