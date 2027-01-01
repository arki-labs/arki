/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, for `fromRouter`: its tools are picked from meta at boot, so the type is a plain record;
 * - law 2, `hidden` is not a security boundary: authorization happens in middleware at run time;
 * - law 3, tools run through the gateway client: which function gets called is a runtime path;
 * - law 4, "it does not throw": TypeScript does not type what a function throws;
 * - law 5, fail closed before the gateway: an order of runtime steps;
 * - law 6, for `fromRouter`: a router-first procedure's errors are checked at boot (`ARKI_MCP_E002`, `ARKI_MCP_E003`);
 * - law 7, no second output parse: a runtime behaviour;
 * - law 8, `ToolCall` is trusted host context: where a value comes from is not in the types;
 * - law 9, no tables and no server: a package boundary, not a type;
 * - law 10, JSDoc on every code: held by `arki-library-check` (`ERR_E001`);
 * - law 11, logging: held by lint, not by types;
 * - law 12, types written once: held by `policy.test-d.ts` and review;
 * - law 13, no deleted exports: a release rule.
 */
import type { ContractRouterClient } from '@orpc/contract';
import { oc } from '@orpc/contract';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import { defineFailure, isFailure } from '@arki/failure';
import { errorMap } from '@arki/failure/orpc';

import type { ToolCall } from './index.js';
import { asTool } from './contract.js';
import { Forbidden, fromRpc } from './orpc.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const call: ToolCall;

const Missing = defineFailure('catalog.missing', { status: 404, message: 'No item has this id.', remediation: 'List ids first.' });
const Other = defineFailure('catalog.other', { status: 409, message: 'Another failure.', remediation: 'None.' });
const policy = { description: 'Find an item by id.', access: 'public', effect: 'read' } as const;
const lookup = asTool(
  oc
    .input(z.object({ id: z.string() }))
    .output(z.object({ name: z.string() }))
    .errors(errorMap(Missing)),
  policy,
);
const contract = { lookup, privateLookup: oc.input(z.string()).output(z.string()) };
declare const client: ContractRouterClient<typeof contract>;
const tools = fromRpc({ feature: 'catalog', contract, router: {} }, { client: () => client });

describe('the laws the compiler holds', () => {
  it('law 1: only a procedure marked with asTool becomes a tool', () => {
    void tools.catalog_lookup;
    // @ts-expect-error -- `privateLookup` has no `asTool`, so `fromRpc` gives no tool for it
    void tools.catalog_private_lookup;
  });

  it('law 4: a refused call comes back as a failure in the result type', async () => {
    const result = await tools.catalog_lookup.run({ id: 'a' }, call);
    if (!isFailure(result)) void result.name;
    // @ts-expect-error -- the result may be a failure, so the output is not usable before the check
    void result.name;
    expectTypeOf(Forbidden()).toExtend<typeof result>();
    // @ts-expect-error -- a failure the contract does not declare is not a possible result
    expectTypeOf(Other()).toExtend<typeof result>();
  });

  it('law 6: an exposed tool declares only canonical errorMap errors whose code matches the key', () => {
    const canonical = asTool(oc.errors(errorMap(Missing)), policy);
    void fromRpc({ feature: 'a', contract: { canonical }, router: {} }, { client: () => ({ canonical: () => Promise.resolve() }) });
    const raw = asTool(oc.errors({ BUSINESS: {} }), policy);
    // @ts-expect-error -- `BUSINESS` is a raw error, not a canonical `errorMap(...)` definition
    void fromRpc({ feature: 'a', contract: { raw }, router: {} }, { client: () => ({ raw: () => Promise.resolve() }) });
    const mismatch = asTool(oc.errors({ OTHER: errorMap(Missing)['catalog.missing'] }), policy);
    // @ts-expect-error -- the definition's code `catalog.missing` is not its key `OTHER`
    void fromRpc({ feature: 'a', contract: { mismatch }, router: {} }, { client: () => ({ mismatch: () => Promise.resolve() }) });
  });
});
