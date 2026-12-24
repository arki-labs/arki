/**
 * Properties of the financial functions on real compiled formulas: the
 * payment equation round-trips through each of its unknowns, the cumulative
 * functions are the sums of the per-period ones, the float results agree with
 * `@arki/math`'s own finance functions (written separately, on another sign
 * rule), and Decimal agrees with float (MIRR included).
 */
import { attempt, orThrow } from '@arki/failure';
import { futureValue, netPresentValue, payment, presentValue } from '@arki/math/finance/float';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { compile as compileDecimal, evaluate as evaluateDecimal } from '../../decimal.js';
import { compile, evaluate } from '../../float.js';
import { parseText } from '../../parser.js';
import { evaluate as evaluateRational } from '../../rational.js';
import { excel as excelDecimal } from '../decimal.js';
import { excel as excelFloat } from '../float.js';
import { excel as excelRational } from '../rational.js';

/** A compiled float formula over the named variables. */
function formula<const V extends string>(text: string, variables: readonly V[]) {
  return compile(parseText(text, { language: excelFloat }), { language: excelFloat, variables });
}

function value(text: string): number {
  const result = evaluate(text, { language: excelFloat });
  if (typeof result !== 'number') throw new TypeError(`${text} failed: ${String(result.cause)}`);
  return result;
}

const rate = fc.double({ min: -0.5, max: 0.5, noNaN: true }).filter(r => Math.abs(r) > 1e-6);
const nper = fc.integer({ min: 1, max: 480 });
const money = fc.double({ min: -1e6, max: 1e6, noNaN: true });
const type = fc.constantFrom(0, 1);

/** Equal to `digits` significant digits of the larger magnitude involved. */
function near(actual: number, expected: number, size: number, digits = 9): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(10 ** -digits * Math.max(1, size));
}

describe('the payment equation round-trips', () => {
  const pmt = formula('PMT(rate, nper, pv, fv, type)', ['rate', 'nper', 'pv', 'fv', 'type']);
  const pv = formula('PV(rate, nper, PMT(rate, nper, pv, fv, type), fv, type)', ['rate', 'nper', 'pv', 'fv', 'type']);
  const fv = formula('FV(rate, nper, PMT(rate, nper, pv, fv, type), pv, type)', ['rate', 'nper', 'pv', 'fv', 'type']);
  const periods = formula('NPER(rate, PMT(rate, nper, pv, fv, type), pv, fv, type)', [
    'rate',
    'nper',
    'pv',
    'fv',
    'type',
  ]);

  it('PV(PMT(pv)) is pv and FV(PMT(fv)) is fv', async () => {
    await fc.assert(
      fc.property(rate, nper, money, money, type, (r, n, presentAmount, futureAmount, t) => {
        const scope = { rate: r, nper: n, pv: presentAmount, fv: futureAmount, type: t };
        // The terms grow with (1 + rate)^nper, so the round trip holds relative to them.
        const size = (Math.abs(presentAmount) + Math.abs(futureAmount)) * Math.max(1, (1 + r) ** n, (1 + r) ** -n);
        near(pv(scope), presentAmount, size);
        near(fv(scope), futureAmount, size);
      }),
    );
  });

  it('NPER(PMT(nper)) is nper, for a loan paid off with a positive rate', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: 0.0001, max: 0.3, noNaN: true }),
        nper,
        fc.double({ min: 1, max: 1e6, noNaN: true }),
        type,
        (r, n, loan, t) => {
          // When (1 + rate)^nper is huge the payment is almost all interest, and a last-digit
          // change in it moves nper by whole periods: the question itself is ill-conditioned there.
          fc.pre((1 + r) ** n <= 1000);
          near(periods({ rate: r, nper: n, pv: loan, fv: 0, type: t }), n, n, 7);
          expect(pmt({ rate: r, nper: n, pv: loan, fv: 0, type: t })).toBeLessThan(0);
        },
      ),
    );
  });

  it('RATE(PMT(rate)) is rate', async () => {
    const solved = formula('RATE(nper, PMT(rate, nper, pv, 0, type), pv, 0, type)', ['rate', 'nper', 'pv', 'type']);
    await fc.assert(
      fc.property(
        fc.double({ min: 0.001, max: 0.2, noNaN: true }),
        fc.integer({ min: 2, max: 360 }),
        fc.double({ min: 100, max: 1e6, noNaN: true }),
        type,
        (r, n, loan, t) => {
          near(solved({ rate: r, nper: n, pv: loan, type: t }), r, 1, 8);
        },
      ),
    );
  });

  it('EFFECT and NOMINAL undo each other', async () => {
    const back = formula('NOMINAL(EFFECT(rate, n), n)', ['rate', 'n']);
    await fc.assert(
      fc.property(fc.double({ min: 0.0001, max: 1, noNaN: true }), fc.integer({ min: 1, max: 365 }), (r, n) => {
        near(back({ rate: r, n }), r, r, 12);
      }),
    );
  });
});

describe('the cumulative functions are sums of the per-period ones', () => {
  const loan = fc.record({
    rate: fc.double({ min: 0.0001, max: 0.2, noNaN: true }),
    nper: fc.integer({ min: 2, max: 120 }),
    pv: fc.double({ min: 1, max: 1e6, noNaN: true }),
    type,
  });
  const span = loan.chain(terms =>
    fc
      .tuple(fc.integer({ min: 1, max: terms.nper }), fc.integer({ min: 1, max: terms.nper }))
      .map(([a, b]) => ({ ...terms, start: Math.min(a, b), end: Math.max(a, b) })),
  );

  it('CUMPRINC is the sum of PPMT and CUMIPMT the sum of IPMT over the same periods', async () => {
    await fc.assert(
      fc.property(span, ({ rate: r, nper: n, pv, type: t, start, end }) => {
        let principal = 0;
        let interest = 0;
        for (let per = start; per <= end; per++) {
          principal += value(`PPMT(${r}, ${per}, ${n}, ${pv}, 0, ${t})`);
          interest += value(`IPMT(${r}, ${per}, ${n}, ${pv}, 0, ${t})`);
        }
        // Each balance carries a last-digit error that grows with (1 + rate)^nper.
        const size = pv * (1 + r) ** n;
        near(value(`CUMPRINC(${r}, ${n}, ${pv}, ${start}, ${end}, ${t})`), principal, size, 12);
        near(value(`CUMIPMT(${r}, ${n}, ${pv}, ${start}, ${end}, ${t})`), interest, size, 12);
      }),
      { numRuns: 50 },
    );
  });

  it('over the whole loan the principal repaid is the loan', async () => {
    await fc.assert(
      fc.property(loan, ({ rate: r, nper: n, pv, type: t }) => {
        // pv + pmt/rate is about -pv/(1+rate)^nper: its last-digit error grows with (1+rate)^nper.
        near(value(`CUMPRINC(${r}, ${n}, ${pv}, 1, ${n}, ${t})`), -pv, pv * (1 + r) ** n, 12);
      }),
    );
  });
});

describe('float agrees with @arki/math’s finance functions (Excel’s sign rule negated)', () => {
  it('FV, PV, PMT and NPV', async () => {
    const excelFv = formula('FV(rate, nper, pmt, pv, type)', ['rate', 'nper', 'pmt', 'pv', 'type']);
    const excelPv = formula('PV(rate, nper, pmt, 0, type)', ['rate', 'nper', 'pmt', 'type']);
    const excelPmt = formula('PMT(rate, nper, pv, 0, type)', ['rate', 'nper', 'pv', 'type']);
    await fc.assert(
      fc.property(
        fc.double({ min: -0.2, max: 0.2, noNaN: true }).filter(r => Math.abs(r) > 1e-6),
        fc.integer({ min: 1, max: 240 }),
        money,
        money,
        type,
        (r, n, amount, level, t) => {
          const timing = t === 0 ? 'end' : 'begin';
          const size = (Math.abs(amount) + Math.abs(level) * n) * Math.max((1 + r) ** n, (1 + r) ** -n);
          near(
            excelFv({ rate: r, nper: n, pmt: level, pv: amount, type: t }),
            -futureValue(amount, r, n, { payment: level, timing }),
            size,
          );
          near(excelPv({ rate: r, nper: n, pmt: level, type: t }), -presentValue(0, r, n, { payment: level, timing }), size);
          near(excelPmt({ rate: r, nper: n, pv: amount, type: t }), -payment(amount, r, n, { timing }), size);
        },
      ),
    );
    await fc.assert(
      fc.property(
        fc.double({ min: -0.5, max: 1, noNaN: true }),
        fc.array(money, { minLength: 1, maxLength: 20 }),
        (r, flows) => {
          const size = flows.reduce((total, flow) => total + Math.abs(flow), 0) * 2 ** flows.length;
          near(value(`NPV(${r}, ${flows.join(', ')})`), netPresentValue(r, flows), size);
        },
      ),
    );
  });
});

describe('Decimal agrees with float', () => {
  const names = ['PV', 'FV', 'PMT', 'IPMT', 'PPMT', 'NPER'] as const;
  const decimal = names.map(name => {
    const text =
      name === 'IPMT' || name === 'PPMT'
        ? `${name}(rate, per, nper, a, b, type)`
        : name === 'NPER'
          ? 'NPER(rate, PMT(rate, nper, a, b, type), a, b, type)'
          : `${name}(rate, nper, a, b, type)`;
    const variables = ['rate', 'per', 'nper', 'a', 'b', 'type'] as const;
    return {
      text,
      float: formula(text, variables),
      decimal: compileDecimal(parseText(text, { language: excelDecimal }), {
        language: excelDecimal,
        variables,
        scale: 30,
        rounding: 'halfEven',
      }),
    };
  });

  it('on the time-value-of-money functions, to float precision', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2000 }).map(basis => basis / 10_000),
        fc.integer({ min: 1, max: 360 }),
        fc.integer({ min: -100_000, max: 100_000 }),
        fc.integer({ min: -100_000, max: 100_000 }),
        type,
        (r, n, a, b, t) => {
          const per = Math.max(1, Math.floor(n / 2));
          const scope = { rate: r, per, nper: n, a, b, type: t };
          for (const { text, float, decimal: exact } of decimal) {
            // NPER of a payment that is almost all interest is ill-conditioned (see above): float's
            // last-digit error can tip it to no answer while Decimal's 30 digits still find one.
            if (text.startsWith('NPER') && (1 + r) ** n > 1000) continue;
            // With fv = −pv the payment is exactly the interest, so every period count solves the
            // equation (0/0): Decimal says #NUM!, float's rounding noise picks some number.
            if (text.startsWith('NPER') && a + b === 0) continue;
            // An argument with no answer (NPER on a payment that never covers the interest)
            // must have none in both domains.
            const expected = attempt(() => float(scope), error => ({ error }));
            const actual = attempt(
              () => Number(exact({ ...scope, rate: String(r) }).toString()),
              error => ({ error }),
            );
            if (typeof expected !== 'number' || typeof actual !== 'number') {
              expect([typeof expected, typeof actual], text).toEqual(['object', 'object']);
              continue;
            }
            const size = (Math.abs(a) + Math.abs(b)) * (1 + r) ** n;
            expect(Math.abs(actual - expected), text).toBeLessThanOrEqual(1e-9 * Math.max(1, size));
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it('on MIRR, whose (n − 1)th root Decimal rounds to its scale', async () => {
    const flows = fc
      .tuple(
        fc.integer({ min: -100_000, max: -1 }),
        fc.array(fc.integer({ min: -100_000, max: 100_000 }), { minLength: 1, maxLength: 12 }),
      )
      .filter(([, rest]) => rest.some(flow => flow > 0));
    const rate = fc.integer({ min: -5000, max: 5000 }).map(basis => basis / 10_000);
    await fc.assert(
      fc.property(flows, rate, rate, ([first, rest], finance, reinvest) => {
        const text = `MIRR({${[first, ...rest].join(', ')}}, ${finance}, ${reinvest})`;
        const expected = value(text);
        const actual = orThrow(
          evaluateDecimal(text, { language: excelDecimal, scale: 30, rounding: 'halfEven' }),
        ).toNumber();
        expect(Math.abs(actual - expected), text).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(expected)));
      }),
      { numRuns: 60 },
    );
  });

  it('on the cumulative functions, from the first period or a later one', async () => {
    const texts = ['CUMPRINC(rate, nper, pv, first, last, type)', 'CUMIPMT(rate, nper, pv, first, last, type)'];
    const variables = ['rate', 'nper', 'pv', 'first', 'last', 'type'] as const;
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2000 }).map(basis => basis / 10_000),
        fc.integer({ min: 1, max: 120 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.boolean(),
        type,
        (r, n, pv, fromFirst, t) => {
          const scope = { rate: r, nper: n, pv, first: fromFirst ? 1 : Math.ceil(n / 2), last: n, type: t };
          for (const text of texts) {
            const expected = formula(text, variables)(scope);
            const exact = compileDecimal(parseText(text, { language: excelDecimal }), {
              language: excelDecimal,
              variables,
              scale: 20,
              rounding: 'halfEven',
            });
            const actual = Number(exact({ ...scope, rate: String(r) }).toString());
            expect(Math.abs(actual - expected), text).toBeLessThanOrEqual(1e-9 * pv * (1 + r) ** n);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it('on depreciation', async () => {
    const texts = ['DB(cost, salvage, life, period)', 'DDB(cost, salvage, life, period)', 'VDB(cost, salvage, life, 0, period)'];
    const variables = ['cost', 'salvage', 'life', 'period'] as const;
    await fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 1_000_000 }),
        fc.integer({ min: 0, max: 99 }),
        fc.integer({ min: 2, max: 40 }),
        fc.integer({ min: 1, max: 40 }),
        (cost, salvagePercent, life, period) => {
          const scope = { cost, salvage: (cost * salvagePercent) / 100, life, period: Math.min(period, life) };
          for (const template of texts) {
            // VDB with neither life nor end_period a literal has no step bound at compile, so life is written in.
            const text = template.startsWith('VDB') ? template.replace('life', String(life)) : template;
            const expected = formula(text, variables)(scope);
            const exact = compileDecimal(parseText(text, { language: excelDecimal }), {
              language: excelDecimal,
              variables,
              scale: 20,
              rounding: 'halfEven',
            });
            expect(Math.abs(Number(exact(scope).toString()) - expected), text).toBeLessThanOrEqual(1e-9 * cost);
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('fractional prices', () => {
  it('DOLLARFR undoes DOLLARDE exactly in Rational', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -10_000, max: 10_000 }),
        fc.integer({ min: 1, max: 1000 }),
        (whole, fraction) => {
          // A fractional price: the whole part, then a numerator below `fraction` in its decimal places.
          const places = String(fraction - 1).length;
          const numerator = Math.abs(whole) % fraction;
          const price = `${whole}.${String(numerator).padStart(places, '0')}`;
          const back = orThrow(
            evaluateRational(`DOLLARFR(DOLLARDE(${price}, ${fraction}), ${fraction})`, { language: excelRational }),
          );
          expect(back.eq(orThrow(evaluateRational(price, { language: excelRational })))).toBe(true);
        },
      ),
    );
  });
});
