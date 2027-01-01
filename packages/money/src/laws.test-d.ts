/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, hybrid storage: `units` is typed `number | bigint`; which one a value holds, and that `-0` never occurs, is runtime;
 * - law 2, no default rounding: the mode is optional, so `times('1.19')` compiles and throws `RoundingNecessaryError` at runtime;
 * - law 3, decimals from the ISO table: a table lookup, not a type;
 * - law 4, no global currency registry: a design rule; a module-level map would still compile;
 * - law 5, `Money` is not frozen: a runtime property of the object;
 * - law 7, one rounding and exact rates: `exchangeRate('EUR', 'USD', 1.1)` compiles; the runtime reads the number as exact decimal text;
 * - law 8, the unary part: `+price` and `price.valueOf()` compile (the result is `never`) and throw at runtime;
 * - law 9, the builder part: TypeScript does not type what a builder throws;
 * - law 10, no silent wrong amount: checks on stored values and on product size run at runtime;
 * - law 11, optional peers: an import graph is not in the types;
 * - law 12, no `any`, `@ts-ignore` or unsafe casts: held by lint and review.
 */
import { describe, it } from 'vitest';

import { isMoneyFailure, money, Money } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
const eur = money('19.99', 'EUR');
const usd = money('5.00', 'USD');

describe('the laws the compiler holds', () => {
  it('law 6: a Money<EUR> cannot meet a Money<USD>', () => {
    const same = eur.plus(money('1.00', 'EUR'));
    // @ts-expect-error -- Money<'USD'> is not a Money<'EUR'>
    const mixed = eur.plus(usd);
    void [same, mixed];
  });

  it('law 8: money never meets a number in arithmetic', () => {
    const counted = eur.times(2);
    // @ts-expect-error -- a Money is not a number operand
    const scaled = eur * 2;
    // @ts-expect-error -- `+` is not defined between Money and number
    const added = eur + 1; // eslint-disable-line @typescript-eslint/restrict-plus-operands -- the broken form is the check
    void [counted, scaled, added];
  });

  it('law 9: a door returns a failure the caller must check before use', () => {
    const parsed = Money.parse('1.00 EUR');
    const checked = isMoneyFailure(parsed) ? parsed.code : parsed.toDecimalString();
    // @ts-expect-error -- the result may be a failure, which has no `toDecimalString`
    const unchecked = parsed.toDecimalString();
    void [checked, unchecked];
  });
});
