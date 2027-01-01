/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, only `40001` and `40P01` retried: a runtime behaviour, proved on real Postgres;
 * - law 2, no effect inside transactional code: a `fetch` in the callback still compiles;
 * - law 3, portable transaction and oRPC entries: an import graph, held by the runtime smoke checks;
 * - law 4, `transact` is the last `.use()`: checked when the pipeline is built (`ARKI_DB_TX_E004`);
 * - law 5, one owner per PGlite directory: a runtime lock;
 * - law 6, JSDoc on every error code: held by `arki-library-check`;
 * - law 7, beyond the id column: that no app id is declared here is a review rule;
 * - law 8, no app name in source: a review rule;
 * - law 9, no deleted public export: a review rule;
 * - law 10, beyond the result type: rollback, restored identity and no replay on cleanup are runtime behaviours;
 * - law 11, beyond the contract: reading `result.output` and keeping the result context is a runtime behaviour;
 * - law 12, retry proved on real Postgres: a test rule.
 */
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { oc } from '@orpc/contract';
import { implement } from '@orpc/server';
import { describe, it } from 'vitest';
import { z } from 'zod';

import { defineId } from '@arki/contracts';
import { defineFailure, isFailure } from '@arki/failure';

import type { Repos } from './dot.js';
import type { TransactionalDb } from './transaction.js';
import { idColumns } from './id-factory.js';
import { transactionalProcedure, transactionalProcedureConfig, transactionErrorMap } from './orpc.js';
import { runTransaction } from './transaction.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const storyId = defineId('sty_');
const Refused = defineFailure('laws.refused');
declare const db: TransactionalDb<{ id: number }>;
declare const maybe: boolean;
declare const liteDb: PgliteDatabase;
declare const repositories: Repos<{ readonly accounts: (db: unknown) => { balance(): Promise<number> } }>;

describe('the laws the compiler holds', () => {
  it('law 7: an id column is built from a `defineId` declaration of `@arki/contracts`', () => {
    const story = idColumns(storyId);
    // @ts-expect-error -- a bare prefix is not a declaration: it has no schema and no `create`
    const bare = idColumns('sty_');
    // @ts-expect-error -- a schema alone is not a declaration: it cannot create the id
    const schemaOnly = idColumns({ schema: z.string() });
    void [story, bare, schemaOnly];
  });

  it('law 10: a returned failure keeps its exact type in the transaction result', async () => {
    const result = await runTransaction(db, () => Promise.resolve(maybe ? Refused() : { id: 1 }));
    // @ts-expect-error -- the result may be the `Refused` the work returned, or a transaction failure
    const unchecked: { id: number } = result;
    if (isFailure(result)) return;
    const row: { id: number } = result;
    void [unchecked, row];
  });

  it('law 11: a transactional procedure runs only on a contract that declares `transactionErrorMap`', () => {
    const transact = transactionalProcedure(liteDb, { repos: () => repositories });
    const declared = implement(oc.errors(transactionErrorMap).output(z.number()), transactionalProcedureConfig).use(
      transact,
    );
    // @ts-expect-error -- the contract lacks `transactionErrorMap`, so the transaction failures have no wire shape
    const undeclared = implement(oc.output(z.number()), transactionalProcedureConfig).use(transact);
    void [declared, undeclared];
  });
});
