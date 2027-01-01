/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, beyond the frame shapes: a key or a table name is a plain `string`, so data hidden in one still compiles;
 * - law 2, a grant filters before the batch window, and resume depends on the cursor's age: a runtime order;
 * - law 3, no `SECURITY DEFINER`, no DDL: SQL text, held by the migration tests;
 * - law 4, no `async function*`: held by review and the Hermes runtime check;
 * - law 5, optional peers: an import graph, held by `bun run test:peers`;
 * - law 6, logging: held by lint, not by types;
 * - law 7, beyond the code list: TypeScript does not type what a function throws;
 * - law 8, no promise of ordering or exactly-once: a documentation rule;
 * - law 9, beyond `receipts`: the hub's own frame code and an app's mutation response put plain strings on the wire;
 * - law 10, JSDoc on every error code: held by `arki-library-check` (`ERR_E001`).
 */
import { describe, expectTypeOf, it } from 'vitest';

import type { LiveError, LiveEvent, LiveReceipt, LiveReceipts, LiveSourceEvent } from './index.js';
import { LIVE_ERROR_CODES, liveReceipts } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const error: LiveError;
declare const receive: (event: LiveSourceEvent) => void;

const todos = { schema: 'public', table: 'todos' };

describe('the laws the compiler holds', () => {
  it('law 1: a change hint names tables and keys only, with no field for row data', () => {
    receive({ kind: 'change', tags: [{ ...todos, keys: ['42'] }], txid: '7' });
    // @ts-expect-error -- a source hint has no field for the changed row
    receive({ kind: 'change', tags: [todos], row: { id: 42, title: 'secret' } });
    // @ts-expect-error -- a tag names a table and its keys, not the row's values
    receive({ kind: 'change', tags: [{ ...todos, values: { title: 'secret' } }] });

    const frame: LiveEvent = { kind: 'change', cursor: 'c'.repeat(16), tags: [todos], txids: [] };
    void frame;
    // @ts-expect-error -- a change frame on the wire has no field for row data either
    const leaky: LiveEvent = { kind: 'change', cursor: 'c'.repeat(16), tags: [todos], txids: [], rows: [] };
    void leaky;
  });

  it('law 7: a LiveError code is one of LIVE_ERROR_CODES', () => {
    if (error.code === LIVE_ERROR_CODES.auth) return;
    // @ts-expect-error -- `ARKI_LIVE_E999` is not a live code, so the comparison can never be true
    if (error.code === 'ARKI_LIVE_E999') return;
    error.remediation satisfies string;
  });

  it('law 9: frames carry receipts from liveReceipts, never a raw transaction id', () => {
    const receipts: LiveReceipts = liveReceipts({ app: 'todos', secret: 's'.repeat(32) });
    expectTypeOf(receipts.of('7')).toEqualTypeOf<Promise<LiveReceipt>>();
    // @ts-expect-error -- a receipts object that hands back the raw transaction id does not compile
    const leaky: LiveReceipts = { of: (txid: string) => Promise.resolve(txid) };
    void leaky;

    // @ts-expect-error -- a decimal transaction id is a plain string, not a receipt
    const raw: LiveReceipt = '7';
    void raw;
    // A receipt is still a string wherever one is read or compared.
    expectTypeOf<LiveReceipt>().toExtend<string>();
  });
});
