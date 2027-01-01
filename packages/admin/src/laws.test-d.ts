/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the code's type: that every deliberate failure is an `AdminError` is what the code throws, and TypeScript does not type throws;
 * - law 2, no renumbered code: a review rule on `ADMIN_ERROR_CODES`;
 * - law 3, beyond a literal status: a plain `number`, and a union that mixes good and bad literals, are checked at runtime (`ARKI_ADMIN_E014`);
 * - law 4, nothing private on the wire: a runtime behaviour of the dispatcher;
 * - law 5, the 404 and `ARKI_ADMIN_E014`: the `FOREMAN_*` keys are read from the environment at runtime;
 * - law 6, one run per `executionId`: a receipt store behaviour, held by the receipt tests;
 * - law 7, `FOREMAN_WRITES=on` needs a claiming store: an environment value, checked at runtime (`ARKI_ADMIN_E017`);
 * - law 8, beyond the schema type: the JSON Schema comes from the schema at runtime;
 * - law 9, beyond the renderer type: which renderers Foreman bundles is not in the types;
 * - law 10, no secrets and no Node built-ins at the root: an import graph, held by the runtime checks;
 * - law 11, JSDoc on every error code: held by library-check.
 */
import * as v from 'valibot';
import { describe, it } from 'vitest';

import { z } from '@arki/contracts';

import { ADMIN_ERROR_CODES, AdminError, defineModule, defineRead, defineSignal, moduleError } from './module.ts';
import { PANEL_RENDERER } from './panels.ts';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const error: AdminError;
declare const status: number;
const Board = (): null => null;

const today = defineRead({
  id: 'shop.today',
  summary: 'Today',
  permission: 'shop:read',
  input: z.object({}),
  output: z.object({ orders: z.number() }),
  load: () => Promise.resolve({ orders: 1 }),
});

describe('the laws the compiler holds', () => {
  it('law 1: an AdminError carries a code from ADMIN_ERROR_CODES, and a match is on that code', () => {
    const coded = new AdminError(ADMIN_ERROR_CODES.invalidConfig, 'Bad config.', 'Fix the config.');
    // @ts-expect-error -- the code is one of `ADMIN_ERROR_CODES`, not any string
    const madeUp = new AdminError('ARKI_ADMIN_E999', 'Bad config.', 'Fix the config.');
    const known = error.code === ADMIN_ERROR_CODES.writesDisabled;
    // @ts-expect-error -- no admin code has this value, so the match can never be true
    const unknown = error.code === 'ARKI_ADMIN_E999';
    void [coded, madeUp, known, unknown];
  });

  it('law 3: moduleError takes a status from 400 to 599; a literal outside that range does not compile', () => {
    moduleError('SHOP_E001', 409, 'Order ord_1 is already shipped.', 'Reload the order.');
    moduleError('SHOP_E002', 400, 'Bad order.', 'Fix the order.');
    moduleError('SHOP_E003', 599, 'Upstream failed.', 'Retry later.');
    // @ts-expect-error -- 200 is a success status, not a refusal
    moduleError('SHOP_E001', 200, 'Order ord_1 is already shipped.', 'Reload the order.');
    // @ts-expect-error -- 399 is below the HTTP error range
    moduleError('SHOP_E001', 399, 'Order ord_1 is already shipped.', 'Reload the order.');
    // @ts-expect-error -- 600 is above the HTTP error range
    moduleError('SHOP_E001', 600, 'Order ord_1 is already shipped.', 'Reload the order.');
    // @ts-expect-error -- a status is a whole number
    moduleError('SHOP_E001', 409.5, 'Order ord_1 is already shipped.', 'Reload the order.');
    // A plain `number` and a generic wrapper compile; the runtime checks them (`ARKI_ADMIN_E014`).
    moduleError('SHOP_E001', status, 'Order ord_1 is already shipped.', 'Reload the order.');
    const refuse = <S extends number>(httpStatus: S) => moduleError('SHOP_E001', httpStatus, 'Refused.', 'Reload the order.');
    void refuse;
  });

  it('law 8: a read, action and signal take a Standard Schema, from any library, and nothing else', () => {
    defineRead({
      id: 'shop.orders',
      summary: 'Orders',
      permission: 'shop:read',
      input: v.object({ limit: v.number() }),
      output: z.array(z.string()),
      load: ({ limit }) => Promise.resolve(Array.from({ length: limit }, (_, index) => String(index))),
    });
    defineRead({
      id: 'shop.plain',
      summary: 'Plain',
      permission: 'shop:read',
      // @ts-expect-error -- a plain object describing fields is not a Standard Schema
      input: { limit: 'number' },
      output: z.array(z.string()),
      load: () => Promise.resolve([]),
    });
    defineSignal({ id: 'shop.ordered', summary: 'Ordered', payload: z.object({ orderId: z.string() }) });
    // @ts-expect-error -- a signal payload is a Standard Schema too
    defineSignal({ id: 'shop.plain', summary: 'Plain', payload: { orderId: 'string' } });
  });

  it('law 9: a panel names its renderer by id; it never carries a component', () => {
    defineModule({
      id: '@acme/shop',
      version: '1.0.0',
      reads: { today },
      actions: {},
      panels: [{ id: 'today', renderer: PANEL_RENDERER.board, read: 'today', actions: [] }],
    });
    defineModule({
      id: '@acme/shop',
      version: '1.0.0',
      reads: { today },
      actions: {},
      // @ts-expect-error -- a manifest never ships code: `renderer` is an id string, not a component
      panels: [{ id: 'today', renderer: Board, read: 'today', actions: [] }],
    });
  });
});
