/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 3, no default rounding: `toScale` and `dividedBy` take the rounding as an optional argument, and a
 *   result that needs it throws `RoundingNecessaryError` at run time;
 * - law 5, the digit and exponent limits: a size a value has at run time;
 * - law 7, accuracy checked against reference data: how the package is tested;
 * - law 8, the one dependency and no `node:*` imports: the lint config and the layer rules hold it;
 * - law 10, what does not belong here: a scope decision;
 * - law 11, benchmarks: how the package is worked on;
 * - law 12, no `any` and no casts: the lint config holds it.
 *
 * Partly held: law 1 for the layer a result's type names (a `Decimal` still takes a `number` input, on
 * purpose), and law 4 for arithmetic operators (unary `+d` compiles and throws at run time).
 */
import { describe, expectTypeOf, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { Decimal } from './index.js';
import * as root from './index.js';
import { decimal, findRoot, parseDecimal } from './index.js';
import * as linearAlgebra from './linear-algebra.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const price = decimal('19.99');

describe('the laws the compiler holds', () => {
  it('law 1: a result says which layer it is in', () => {
    const exact: Decimal = price.plus('0.01');
    void exact;
    // @ts-expect-error -- a Decimal result is exact, not a float64 number
    const float: number = price.plus('0.01');
    void float;
  });

  it('law 2: a parser returns a failure that must be narrowed, never NaN or null', () => {
    const parsed = parseDecimal('12.50');
    // @ts-expect-error -- the result may be InvalidNumber or NumberOutOfRange, so it is not a Decimal yet
    parsed.plus(1);
    if (!isFailure(parsed)) expectTypeOf(parsed).toEqualTypeOf<Decimal>();
  });

  it('law 4: a Decimal does not become a float through an operator', () => {
    const converted = price.toNumber() + 1;
    void converted;
    // @ts-expect-error -- `+` on a Decimal and a number would turn it into a float silently
    void (price + 1); // eslint-disable-line @typescript-eslint/restrict-plus-operands -- the broken form this law forbids
    // @ts-expect-error -- `*` on a Decimal would turn it into a float silently
    void (price * 2);
  });

  it('law 6: a numeric method returns NotConverged, which must be narrowed', () => {
    const found = findRoot(x => x * x - 2, [0, 2]);
    // @ts-expect-error -- the result may be NotConverged, which has no root
    void found.root;
    if (!isFailure(found)) void found.root;
  });

  it('law 9: linear-algebra stays out of the root', () => {
    void linearAlgebra.cross;
    // @ts-expect-error -- its short names would clash, so the root does not re-export them
    void root.cross;
  });
});
