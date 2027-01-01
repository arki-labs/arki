/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Held elsewhere by type tests:
 * - a step's failures must be listed on every route it guards: `tests/step-failures.test.ts`;
 * - idempotent routes list every idempotency failure: `tests/idempotency-outcomes.test-d.ts`.
 *
 * Not held by types:
 * - law 1, the rest: a handler hidden under another key, or a contract built inside a function, still compiles;
 * - law 2, the rest: that no built-in code path requires one validator is a review rule;
 * - law 3, a Hono type in the public API is a review rule; the types cannot name what they must not contain;
 * - law 4, the rest: the wire envelope and the registry entry for a new code are runtime and review rules;
 * - law 5, what `@arki/http/client` imports is checked by `test:runtimes`, not by the compiler;
 * - law 6, the address checks after DNS and after every redirect are runtime behaviour;
 * - law 7, a service locator is a design rule;
 * - law 8, message redaction in production is runtime behaviour;
 * - laws 9 and 10 are release rules.
 */
import { describe, it } from 'vitest';
import { z } from 'zod';

import type { StandardSchemaV1 } from '@arki/schema';
import { defineFailure } from '@arki/failure';

import { route, routes } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const OrderNotFound = defineFailure('test.order_not_found', { status: 404 });
const OrderGone = defineFailure('test.order_gone', { status: 410 });
/** A Standard Schema from no particular library. */
declare const anySchema: StandardSchemaV1<unknown, string>;

describe('the laws the compiler holds', () => {
  it('law 1: a contract with a handler field does not compile', () => {
    route.get('/orders', { id: 'orders.list', output: z.string() });
    // @ts-expect-error -- a handler inside a contract; bind it with routes().bind(contract, handler)
    route.get('/orders', { id: 'orders.list', output: z.string(), handler: () => 'order' });
    route.sse('/events', { id: 'events', event: z.string() });
    // @ts-expect-error -- an SSE contract is plain data too
    route.sse('/events', { id: 'events', event: z.string(), handler: () => 'event' });
  });

  it('law 2: a route field takes any Standard Schema, and nothing that is not one', () => {
    route.post('/orders', { id: 'orders.create', body: anySchema });
    // @ts-expect-error -- a parse function is not a Standard Schema
    route.post('/orders', { id: 'orders.create', body: { parse: (value: unknown) => value } });
  });

  it('law 4: a handler cannot return a failure its contract does not list', () => {
    const getOrder = route.get('/orders/:id', {
      id: 'orders.get',
      params: { id: z.string() },
      output: z.string(),
      failures: [OrderNotFound],
    });
    routes().bind(getOrder, () => OrderNotFound());
    // @ts-expect-error -- OrderGone is not in the contract's failures, so it cannot reach the wire uncoded
    routes().bind(getOrder, () => OrderGone());
  });
});
