/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, "never throw it": TypeScript does not type what a function throws;
 * - law 2, one definition with JSDoc: held by `arki-library-check` and review;
 * - law 3, routers stay in the app: a package boundary, not a type;
 * - law 4, no table at import: when code runs is not in the types;
 * - law 6, decimal text and no float compare: the tables store minor units as numbers, and a compare is a runtime choice;
 * - law 7, a refused write writes nothing: a runtime behaviour, proven by the tests;
 * - law 8, an `idempotencyKey` on charging calls: it is optional on most provider calls, so the types do not force it;
 * - law 9, refused webhook writes are rejected before acknowledgement: a runtime behaviour;
 * - law 10, env read at boot: when code runs is not in the types;
 * - law 11, no card data or secrets in logs: a runtime behaviour.
 */
import type { PgColumn } from 'drizzle-orm/pg-core';
import { pgSchema } from 'drizzle-orm/pg-core';
import { describe, expectTypeOf, it } from 'vitest';

import type { FailureOf } from '@arki/failure';
import { isFailure } from '@arki/failure';

import type { RefundRequestData } from './refunds/types.js';
import type { RefundService } from './refunds/service.js';
import type { RefundAmountExceeded } from './refunds/failures.js';
import { createCoreTables } from './core/tables.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const refunds: RefundService;
declare const request: RefundRequestData;
declare const userIdRef: () => PgColumn;
const schema = pgSchema('billing');

describe('the laws the compiler holds', () => {
  it('law 1: an answer a caller must handle is in the result type, so the success is not readable before the check', async () => {
    const result = await refunds.requestRefund(request);
    if (!isFailure(result)) void result.id;
    // @ts-expect-error -- the result may be a `payments.*` failure, so `id` is not there before the check
    void result.id;
    expectTypeOf<FailureOf<typeof RefundAmountExceeded>>().toExtend<typeof result>();
    expectTypeOf<FailureOf<typeof RefundAmountExceeded>['code']>().toEqualTypeOf<'payments.refund_amount_exceeded'>();
  });

  it("law 4: a table factory takes the app's pgSchema and its user id column", () => {
    void createCoreTables({ schema, userIdRef });
    // @ts-expect-error -- the factory needs the user id column of the app
    void createCoreTables({ schema });
    // @ts-expect-error -- the factory needs the app's own `pgSchema`
    void createCoreTables({ userIdRef });
  });

  it('law 5: every owner column is a UserId (usr_...)', () => {
    type SubscriptionRow = ReturnType<typeof createCoreTables>['subscriptions']['$inferInsert'];
    const owner: SubscriptionRow['userId'] = 'usr_1';
    void owner;
    // @ts-expect-error -- an owner id must start with `usr_`
    const stranger: SubscriptionRow['userId'] = 'user-1';
    void stranger;
  });
});
