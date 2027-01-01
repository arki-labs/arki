/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, the rest: equal work is proven by running the contract check, and a failed group is not timed (runtime);
 * - law 2, numbers come from a saved `publish` result (a workflow rule, `--write-readme` holds it);
 * - law 3, only a `publish` run is publishable (decided at runtime from the measured data);
 * - law 4, the rest: provenance fields are filled in at runtime from the machine;
 * - law 5, one timed function per case (code generation at runtime);
 * - law 6, a contract id change is a human decision; the runtime refuses to compare different ids;
 * - law 7, where the package is imported is not visible to its own types;
 * - law 8, a schema version bump is a human decision (the schema is locked to `BenchResult` in `result-schema.ts`);
 * - law 9, stdout, stderr and exit codes are runtime behaviour;
 * - law 10, written-once types and no `any` are held by review and lint, not by the compiler.
 */
import { describe, it } from 'vitest';

import type { Comparison, Summary } from './index.js';
import { compare } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const contract = { id: 'sum/v1', description: 'adds the numbers' };

describe('the laws the compiler holds', () => {
  it('law 1: a compare group without a contract or a baseline does not compile', () => {
    compare({ id: 'sum', title: 'Sum', contract, inputs: [1], baseline: 'a', cases: c => ({ a: c({ run: n => n }) }) });
    // @ts-expect-error -- a compare group has no contract, so nothing proves equal work
    compare({ id: 'sum', title: 'Sum', inputs: [1], baseline: 'a', cases: c => ({ a: c({ run: n => n }) }) });
    // @ts-expect-error -- a compare group has no baseline to rank against
    compare({ id: 'sum', title: 'Sum', contract, inputs: [1], cases: c => ({ a: c({ run: n => n }) }) });
  });

  it('law 4: a summary or a comparison without an interval does not compile', () => {
    const summary: Summary = { estimate: 1, interval: [1, 1], median: 1, min: 1, max: 1, p75: 1, p99: 1, cv: 0, n: 1 };
    // @ts-expect-error -- a number with no 95% interval
    const bare: Summary = { estimate: 1, median: 1, min: 1, max: 1, p75: 1, p99: 1, cv: 0, n: 1 };
    const ranked: Comparison = { case: 'b', ratio: 1, interval: [1, 1], verdict: 'tie' };
    // @ts-expect-error -- a ratio with no 95% interval
    const guessed: Comparison = { case: 'b', ratio: 1, verdict: 'tie' };
    void [summary, bare, ranked, guessed];
  });
});
