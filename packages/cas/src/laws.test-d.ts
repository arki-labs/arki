/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types (each is a fact about values, which a type does not see):
 * - law 1, in part: arithmetic over ℚ with π and e as symbols is how values are computed, which a type does not see;
 * - law 2, π and e as independent transcendentals: a rule of the zero test;
 * - law 3, an undecided sign is "unknown": a rule of the sign oracle;
 * - law 4, real-only: every function has one real meaning at run time;
 * - law 5, never drop a condition: the types only say the list is there, not that it is complete;
 * - law 6, budgets checked before the costly work, within 100 ms: timing and order of checks;
 * - law 7, values never cause `CasError`: a thrown error is not in the types;
 * - law 8, `derivation` gives the same result as `derivative`, with keys and no English: a key is a `string`;
 * - law 9, a verb imports no other verb through the root entry: an import graph is not in the types;
 * - law 10, no `any`, `@ts-ignore` or unsafe casts: held by lint.
 */
import type { Expr } from '@arki/expr';
import { describe, expectTypeOf, it } from 'vitest';

import type { CasResult, Condition } from './core.js';
import type { ExactRoots } from './polynomial.js';
import type * as Root from './index.js';
import type * as DerivativeEntry from './derivative.js';
import { derivative } from './derivative.js';
import { CasError } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const input: Expr;
declare const error: CasError;
declare const found: ExactRoots;
const part = { coefficients: [-2, 0, 0, 1], multiplicity: 1 };

describe('the laws the compiler holds', () => {
  it('law 1: floats appear only in numeric parts, and a result with numeric parts says exact: false', () => {
    const approximate: ExactRoots = { exact: false, roots: [], numeric: [part] };
    // @ts-expect-error -- a result with a numeric part cannot say exact: true
    const claimed: ExactRoots = { exact: true, roots: [], numeric: [part] };
    const closed: ExactRoots = { exact: true, roots: [], numeric: [] };
    // @ts-expect-error -- exact: false needs at least one numeric part
    const empty: ExactRoots = { exact: false, roots: [], numeric: [] };
    expectTypeOf([approximate, claimed, closed, empty]).toEqualTypeOf<ExactRoots[]>();

    if (found.exact) {
      expectTypeOf(found.numeric).toEqualTypeOf<readonly []>();
      // @ts-expect-error -- an exact result has no numeric part to read
      expectTypeOf(found.numeric[0]).toBeObject();
    } else {
      expectTypeOf(found.numeric[0].coefficients).toEqualTypeOf<readonly number[]>();
    }
    // @ts-expect-error -- a root value is an Expr, never a float
    expectTypeOf(found.roots.map(r => r.value.toFixed(3))).toEqualTypeOf<string[]>();
  });

  it('law 5: every result has conditions, and a condition reason is one of three', () => {
    const kept: Condition = { subject: input, relation: 'nonzero', reason: 'assumed' };
    // @ts-expect-error -- 'guessed' is not a condition reason
    const guessed: Condition = { subject: input, relation: 'nonzero', reason: 'guessed' };

    const withConditions: CasResult = { result: input, conditions: [kept, guessed] };
    // @ts-expect-error -- a result without its conditions would drop them
    const dropped: CasResult = { result: input };
    expectTypeOf(withConditions).toEqualTypeOf(dropped);
  });

  it('law 6: a budget name outside CasLimits does not compile', () => {
    expectTypeOf(derivative(input, 'x', { limits: { fuel: 10 } })).toEqualTypeOf<CasResult>();
    // @ts-expect-error -- 'fuell' is not a cas budget
    expectTypeOf(derivative(input, 'x', { limits: { fuell: 10 } })).toEqualTypeOf<CasResult>();
  });

  it('law 7: a CasError code outside CasErrorCode does not compile', () => {
    expectTypeOf(error.code === 'bad-variable').toBeBoolean();
    // @ts-expect-error -- 'bad-input' is not a CasErrorCode, so the comparison is always false
    expectTypeOf(error.code === 'bad-input').toBeBoolean();

    expectTypeOf(new CasError('x is a constant', 'bad-variable')).toEqualTypeOf<CasError>();
    // @ts-expect-error -- 'bad-input' is not a CasErrorCode
    expectTypeOf(new CasError('x is a constant', 'bad-input')).toEqualTypeOf<CasError>();
  });

  it('law 9: the root entry exports no verb; each verb has its own subpath', () => {
    expectTypeOf<typeof DerivativeEntry>().toHaveProperty('derivative');
    expectTypeOf<typeof Root>().toHaveProperty('conditionToLatex');
    // @ts-expect-error -- `derivative` lives in `@arki/cas/derivative`, not in the root entry
    expectTypeOf<typeof Root>().toHaveProperty('derivative');
  });
});
