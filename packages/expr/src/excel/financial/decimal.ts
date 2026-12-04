/**
 * Decimal implementations of the financial functions. A name left out is `not-in-domain` in Decimal.
 *
 * Every function works on exact fractions and rounds once, at the end, to the
 * context's `scale` with its `rounding`. Two kinds of step cannot stay exact,
 * and both round to `scale + 20` digits on the way (the result then reports
 * `exact: false`, and rounding `'unnecessary'` throws `RoundingNecessaryError`):
 *
 * - a power with a fractional exponent (a fractional `nper`, a root in RRI,
 *   NOMINAL and DB's rate) or a logarithm (NPER, PDURATION), unless the
 *   answer comes out exact (`RRI(2, 100, 121)` is exactly 0.1);
 * - an exact step whose digits pass the `digits` budget, such as
 *   `(1 + 0.0525/12)^360`.
 *
 * Rounded once from 20 guard digits, a result can differ from the correctly
 * rounded value in its last digit only when the true value lies within about
 * `10^-(scale + 15)` of a rounding boundary.
 *
 * MIRR takes an (n − 1)th root, like RRI: exact when the root terminates,
 * else rounded as above. RATE and IRR are float-only: they are roots of an
 * equation, found by iteration.
 */
import type { Decimal } from '@arki/math/decimal';
import type { Rational } from '@arki/math/rational';
import { isDecimal } from '@arki/math/decimal';
import { exp, ln } from '@arki/math/decimal-math';
import { DivisionByZeroError, InvalidArgumentError, RoundingNecessaryError } from '@arki/math/errors';
import { ratio } from '@arki/math/rational';

import type { DecimalContext } from '../../decimal.js';
import type { Env } from '../../exact.js';
import type { DecimalTable } from '../tables.js';
import type { financialNames } from './names.js';
import { powersEqual, rationalSize } from '../../exact.js';
import { ExcelError } from '../errors.js';
import { exactList } from '../lists.js';
import { arrayOf, numbersOf, onlyNumbers, valueOf } from '../math-trig/arrays.js';
import {
  argument,
  decimalToFractional,
  evenPrincipalInterest,
  fractionalToDecimal,
  scheduleValue,
  straightLine,
  sumOfYears,
  truncate,
} from './rational.js';

type DecimalEnv = Env<Required<DecimalContext>>;

/** Digits past `scale` that a rounded step keeps. */
const GUARD_DIGITS = 20;
const ZERO = ratio(0);
const ONE = ratio(1);

/** Whether the fraction has a finite decimal expansion: its denominator has no prime factor but 2 and 5. */
function terminates(value: Rational): boolean {
  let rest = value.denominator;
  rest /= rest & -rest;
  while (rest % 5n === 0n) rest /= 5n;
  return rest === 1n;
}

/**
 * One call's arithmetic: exact fractions while they can be, steps rounded to
 * `scale + 20` digits when they cannot, and one rounding of the result.
 */
class Work {
  private rounded = false;

  constructor(
    private readonly name: string,
    private readonly env: DecimalEnv,
  ) {}

  private get guarded(): { readonly scale: number; readonly rounding: 'halfEven' } {
    return { scale: this.env.settings.scale + GUARD_DIGITS, rounding: 'halfEven' };
  }

  /** A step lost exactness. Under rounding `'unnecessary'` that is the caller's choice to make. */
  private inexact(why: string): void {
    if (this.env.settings.rounding === 'unnecessary') {
      throw new RoundingNecessaryError(`${this.name}: ${why}; pass a rounding mode such as "halfEven"`);
    }
    this.rounded = true;
  }

  private toDecimal(value: Rational): Decimal {
    return terminates(value) ? value.toDecimal() : value.toDecimal(this.guarded);
  }

  /** The value itself while its digits fit the `digits` budget (or, in a long walk, the guard digits); else rounded to `scale + 20` digits. */
  keep(value: Rational): Rational {
    const limit = this.walking ? this.guarded.scale + GUARD_DIGITS : this.env.digits;
    if (rationalSize(value) <= limit) return value;
    this.inexact(`an exact step needs more than ${this.env.digits} digits`);
    return value.toDecimal(this.guarded).toRational();
  }

  private walking = false;

  /**
   * Before a walk of `steps` periods that multiplies by `factor` each step:
   * when the exact values would pass the `digits` budget anyway, the walk
   * rounds to guard digits from its first step instead of carrying
   * hundreds of exact digits until it gets there.
   */
  walk(factor: Rational, steps: number): void {
    if (steps * rationalSize(factor) <= this.env.digits) return;
    this.inexact(`${steps} exact steps would need more than ${this.env.digits} digits`);
    this.walking = true;
  }

  /** `base^exponent` for a base > 0, as `exp(exponent·ln(base))` to `scale + 20` digits. Never exact. */
  estimate(base: Rational, exponent: Rational): Rational {
    const logarithm = ln(this.toDecimal(base), this.guarded).toRational();
    return exp(logarithm.times(exponent).toDecimal(this.guarded), this.guarded).toRational();
  }

  /** `base^exponent`: exact for a whole exponent within the `digits` budget, or when a root comes out exact. */
  power(base: Rational, exponent: Rational): Rational {
    if (exponent.isInteger()) {
      const n = exponent.toNumber();
      const size = rationalSize(base);
      if (Number.isSafeInteger(n) && Math.abs(n) * size <= this.env.digits) return base.pow(n);
    }
    if (base.isZero()) {
      if (exponent.isNegative()) throw new DivisionByZeroError(`${this.name}: 0 to a negative power`);
      return exponent.isZero() ? ONE : ZERO;
    }
    if (base.isNegative()) {
      if (!exponent.isInteger()) {
        throw new InvalidArgumentError(`${this.name}: a negative base to a fractional power has no real value`);
      }
      const magnitude = this.power(base.abs(), exponent);
      return exponent.numerator % 2n === 0n ? magnitude : magnitude.negated();
    }
    const candidate = this.estimate(base, exponent);
    if (!exponent.isInteger()) {
      // A root that exists exactly, at `scale` digits or fewer: base^p = nearest^q.
      const nearest = candidate.toDecimal({ scale: this.env.settings.scale, rounding: 'halfEven' }).toRational();
      if (powersEqual(nearest, exponent.denominator, base, exponent.numerator)) return nearest;
    }
    this.inexact('a power with this exponent has no finite decimal value');
    return candidate;
  }

  /** `log_base(x)` for x, base > 0 and base ≠ 1: exact when the answer is a fraction at `scale` digits. */
  logarithm(x: Rational, base: Rational): Rational {
    if (x.eq(ONE)) return ZERO;
    const candidate = ln(this.toDecimal(x), this.guarded)
      .toRational()
      .dividedBy(ln(this.toDecimal(base), this.guarded).toRational());
    const nearest = candidate.toDecimal({ scale: this.env.settings.scale, rounding: 'halfEven' }).toRational();
    if (powersEqual(x, nearest.denominator, base, nearest.numerator)) return nearest;
    this.inexact('a logarithm has no finite decimal value');
    return candidate.toDecimal(this.guarded).toRational();
  }

  /** The result: exact when nothing rounded and it terminates, else rounded once to the context. */
  settle(value: Rational): Decimal {
    if (!this.rounded && terminates(value)) return value.toDecimal();
    if (!this.rounded) this.inexact('the result has no finite decimal expansion');
    this.env.exact = false;
    return value.toDecimal(this.env.settings);
  }
}

/** Excel's `type`: 0 is the end of the period, any other value the start. */
function startFlag(type: Rational | undefined): 0 | 1 {
  return type === undefined || type.isZero() ? 0 : 1;
}

function minimum(a: Rational, b: Rational): Rational {
  return a.lt(b) ? a : b;
}

// ---------------------------------------------------------------------------
// Time value of money: pv·(1+rate)^nper + pmt·(1 + rate·type)·((1+rate)^nper − 1)/rate + fv = 0
// ---------------------------------------------------------------------------

function futureValue(work: Work, rate: Rational, nper: Rational, pmt: Rational, pv: Rational, type: 0 | 1): Rational {
  if (rate.isZero()) return pv.plus(pmt.times(nper)).negated();
  const growth = work.power(ONE.plus(rate), nper);
  return pv
    .times(growth)
    .plus(pmt.times(ONE.plus(rate.times(type))).times(growth.minus(1)).dividedBy(rate))
    .negated();
}

function presentValue(work: Work, rate: Rational, nper: Rational, pmt: Rational, fv: Rational, type: 0 | 1): Rational {
  if (rate.isZero()) return fv.plus(pmt.times(nper)).negated();
  const growth = work.power(ONE.plus(rate), nper);
  return fv
    .plus(pmt.times(ONE.plus(rate.times(type))).times(growth.minus(1)).dividedBy(rate))
    .dividedBy(growth)
    .negated();
}

function payment(work: Work, rate: Rational, nper: Rational, pv: Rational, fv: Rational, type: 0 | 1): Rational {
  if (nper.isZero()) throw new ExcelError('#NUM!', 'PMT needs nper other than 0');
  if (rate.isZero()) return pv.plus(fv).dividedBy(nper).negated();
  const growth = work.power(ONE.plus(rate), nper);
  return pv
    .times(growth)
    .plus(fv)
    .times(rate)
    .dividedBy(ONE.plus(rate.times(type)).times(growth.minus(1)))
    .negated();
}

/** What is still owed right after payment `k` (`k = 0`: the loan itself). */
function balance(work: Work, rate: Rational, k: Rational, pmt: Rational, pv: Rational, type: 0 | 1): Rational {
  return futureValue(work, rate, k, pmt, pv, type).negated().dividedBy(ONE.plus(rate.times(type)));
}

/** The interest inside payment `per`; a payment at the start of period 1 comes before any interest. */
function interestPart(work: Work, rate: Rational, per: Rational, pmt: Rational, pv: Rational, type: 0 | 1): Rational {
  if (type === 1 && per.eq(ONE)) return ZERO;
  return rate.times(balance(work, rate, per.minus(1), pmt, pv, type)).negated();
}

function checkPer(name: string, per: Rational, nper: Rational): void {
  if (per.lt(ONE) || per.gt(nper)) throw new ExcelError('#NUM!', `${name} needs per from 1 to nper`);
}

type PaymentRange = {
  readonly pmt: Rational;
  readonly first: Rational;
  readonly last: Rational;
  readonly type: 0 | 1;
};

function cumulative(
  work: Work,
  name: string,
  args: readonly Decimal[],
): PaymentRange & { readonly rate: Rational; readonly pv: Rational } {
  const rate = at(args, 0);
  const nper = at(args, 1);
  const pv = at(args, 2);
  const startPeriod = at(args, 3);
  const endPeriod = at(args, 4);
  const type = at(args, 5);
  if (!rate.isPositive() || !nper.isPositive() || !pv.isPositive()) {
    throw new ExcelError('#NUM!', `${name} needs rate, nper and pv above 0`);
  }
  const first = truncate(startPeriod);
  const last = truncate(endPeriod);
  if (first.lt(ONE) || last.lt(ONE) || first.gt(last)) {
    throw new ExcelError('#NUM!', `${name} needs 1 <= start_period <= end_period`);
  }
  if (!type.isZero() && !type.eq(ONE)) throw new ExcelError('#NUM!', `${name} needs type 0 or 1`);
  const start = startFlag(type);
  return { rate, pv, pmt: payment(work, rate, nper, pv, ZERO, start), first, last, type: start };
}

/** The principal repaid over payments `first..last`, factored so the two balances never cancel (see `./float.ts`). */
function principalBetween(work: Work, rate: Rational, pv: Rational, range: PaymentRange): Rational {
  const { pmt, type, first, last } = range;
  if (type === 1 && first.eq(ONE)) {
    return last.eq(ONE) ? pmt : pmt.plus(principalBetween(work, rate, pv, { ...range, first: ratio(2) }));
  }
  const timing = ONE.plus(rate.times(type));
  const carried = pv.plus(pmt.times(timing).dividedBy(rate));
  const before = work.power(ONE.plus(rate), first.minus(1));
  const span = work.power(ONE.plus(rate), last.minus(first).plus(1)).minus(1);
  return carried.times(before).times(span).dividedBy(timing);
}

// ---------------------------------------------------------------------------
// Depreciation
// ---------------------------------------------------------------------------

/** A whole number of periods for a loop: the ceiling. The steps budget bounds it at compile (`names.ts`). */
function periodCount(value: Rational): number {
  const whole = truncate(value);
  return Number(whole.lt(value) ? whole.numerator + 1n : whole.numerator);
}

function floor(value: Rational): Rational {
  const whole = truncate(value);
  return whole.gt(value) ? whole.minus(1) : whole;
}

/** Declining-balance depreciation of one period that starts at `before`, never going below `salvage`. */
function decliningStep(
  work: Work,
  before: Rational,
  salvage: Rational,
  rate: Rational,
): { readonly term: Rational; readonly after: Rational } {
  const after = work.keep(before.times(ONE.minus(rate)));
  const term = after.lt(salvage) ? before.minus(salvage) : before.times(rate);
  return { term: term.isNegative() ? ZERO : term, after };
}

/** `min(factor/life, 1)`: the share of the value one period of declining balance takes. */
function decliningRate(factor: Rational, life: Rational): Rational {
  return minimum(factor.dividedBy(life), ONE);
}

/** The value at the start of whole period `period + 1` under declining balance alone. */
function valueAfter(work: Work, cost: Rational, rate: Rational, periods: Rational): Rational {
  if (periods.isZero()) return cost;
  if (rate.eq(ONE)) return ZERO;
  return work.keep(cost.times(work.power(ONE.minus(rate), periods)));
}

/**
 * Declining balance with the switch to straight line over `period` periods
 * of an asset with `remainingLife` periods left; a fractional last period
 * counts in part. The same walk as `switchingTotal` in `./float.ts`.
 */
function switchingTotal(
  work: Work,
  cost: Rational,
  salvage: Rational,
  rate: Rational,
  remainingLife: Rational,
  period: Rational,
): Rational {
  const last = periodCount(period);
  let before = cost;
  let rest = cost.minus(salvage);
  let straight: Rational | undefined;
  let total = ZERO;
  for (let i = 1; i <= last; i++) {
    let term: Rational;
    if (straight === undefined) {
      const step = decliningStep(work, before, salvage, rate);
      before = step.after;
      const line = rest.dividedBy(remainingLife.minus(i - 1));
      if (line.gt(step.term)) {
        straight = line;
        term = line;
      } else {
        term = step.term;
        rest = work.keep(rest.minus(step.term));
      }
    } else {
      term = straight;
    }
    total = work.keep(total.plus(i === last ? term.times(period.plus(1).minus(last)) : term));
  }
  return total;
}

function vdb(work: Work, args: readonly Decimal[]): Rational {
  const cost = argument(args, 0).toRational();
  const salvage = argument(args, 1).toRational();
  const life = argument(args, 2).toRational();
  const startPeriod = argument(args, 3).toRational();
  const endPeriod = argument(args, 4).toRational();
  const factor = args[5]?.toRational() ?? ratio(2);
  const noSwitch = args[6]?.isZero() === false;
  if (
    startPeriod.isNegative() ||
    endPeriod.lt(startPeriod) ||
    endPeriod.gt(life) ||
    cost.isNegative() ||
    salvage.gt(cost) ||
    !factor.isPositive()
  ) {
    throw new ExcelError('#NUM!', 'VDB needs 0 <= start_period <= end_period <= life, salvage <= cost and factor > 0');
  }
  const first = floor(startPeriod);
  const last = periodCount(endPeriod);
  const rate = decliningRate(factor, life);
  work.walk(ONE.minus(rate), last);
  if (noSwitch) {
    let before = valueAfter(work, cost, rate, first);
    let total = ZERO;
    const firstIndex = Number(first.numerator) + 1;
    for (let i = firstIndex; i <= last; i++) {
      const step = decliningStep(work, before, salvage, rate);
      before = step.after;
      let share = ONE;
      if (i === firstIndex) share = minimum(endPeriod, first.plus(1)).minus(startPeriod);
      else if (i === last) share = endPeriod.plus(1).minus(last);
      total = work.keep(total.plus(step.term.times(share)));
    }
    return total;
  }
  const lastWhole = ratio(last);
  let outside = ZERO;
  if (startPeriod.gt(first)) {
    const value = cost.minus(switchingTotal(work, cost, salvage, rate, life, first));
    outside = outside.plus(
      startPeriod.minus(first).times(switchingTotal(work, value, salvage, rate, life.minus(first), ONE)),
    );
  }
  if (endPeriod.lt(lastWhole)) {
    const value = cost.minus(switchingTotal(work, cost, salvage, rate, life, lastWhole.minus(1)));
    outside = outside.plus(
      lastWhole
        .minus(endPeriod)
        .times(switchingTotal(work, value, salvage, rate, life.minus(lastWhole).plus(1), ONE)),
    );
  }
  const value = cost.minus(switchingTotal(work, cost, salvage, rate, life, first));
  return switchingTotal(work, value, salvage, rate, life.minus(first), lastWhole.minus(first)).minus(outside);
}

function db(work: Work, args: readonly Decimal[]): Rational {
  const cost = argument(args, 0).toRational();
  const salvage = argument(args, 1).toRational();
  const life = argument(args, 2).toRational();
  const p = truncate(argument(args, 3).toRational());
  const m = truncate(args[4]?.toRational() ?? ratio(12));
  if (
    !cost.isPositive() ||
    salvage.isNegative() ||
    salvage.gt(cost) ||
    !life.isPositive() ||
    p.lt(ONE) ||
    m.lt(ONE) ||
    m.gt(12)
  ) {
    throw new ExcelError('#NUM!', 'DB needs 0 <= salvage <= cost, cost and life above 0, period >= 1, month 1 to 12');
  }
  if (p.gt(life.plus(1)) || (m.eq(12) && p.gt(life))) throw new ExcelError('#NUM!', 'DB has no such period');
  // Excel rounds the rate to 3 places by definition, so the root needs only enough digits for that.
  const share = salvage.dividedBy(cost);
  const kept = share.isZero() ? ZERO : work.estimate(share, life.inverse());
  const rate = ONE.minus(kept).toDecimal({ scale: 3, rounding: 'halfUp' }).toRational();
  const firstYear = cost.times(rate).times(m).dividedBy(12);
  if (p.eq(ONE)) return firstYear;
  const before = cost.minus(firstYear).times(work.power(ONE.minus(rate), p.minus(2)));
  return p.lte(life) ? before.times(rate) : before.times(rate).times(ratio(12).minus(m)).dividedBy(12);
}

function ddb(work: Work, args: readonly Decimal[]): Rational {
  const cost = argument(args, 0).toRational();
  const salvage = argument(args, 1).toRational();
  const life = argument(args, 2).toRational();
  const period = argument(args, 3).toRational();
  const factor = args[4]?.toRational() ?? ratio(2);
  if (
    cost.isNegative() ||
    salvage.isNegative() ||
    salvage.gt(cost) ||
    !factor.isPositive() ||
    period.lt(ONE) ||
    period.gt(life)
  ) {
    throw new ExcelError('#NUM!', 'DDB needs 0 <= salvage <= cost, factor > 0 and 1 <= period <= life');
  }
  const rate = decliningRate(factor, life);
  if (rate.eq(ONE)) {
    // The first period takes everything above salvage; nothing is left after it.
    return period.eq(ONE) ? cost.minus(salvage) : ZERO;
  }
  return decliningStep(work, valueAfter(work, cost, rate, period.minus(1)), salvage, rate).term;
}

// ---------------------------------------------------------------------------
// MIRR
// ---------------------------------------------------------------------------

/**
 * MIRR: the income compounded to the last period at `reinvest`, against the
 * payments discounted to the first at `finance`, as a rate over n − 1
 * periods. Without both a payment and an income, or with a rate of −100 %,
 * it is #DIV/0!, as in float and Excel.
 */
function modifiedRate(work: Work, values: readonly Rational[], finance: Rational, reinvest: Rational): Rational {
  const financeGrowth = ONE.plus(finance);
  const reinvestGrowth = ONE.plus(reinvest);
  if (financeGrowth.isZero() || reinvestGrowth.isZero()) {
    throw new DivisionByZeroError('MIRR divides by 1 + rate, which is 0');
  }
  const last = values.length - 1;
  let income = ZERO;
  let payments = ZERO;
  for (const [period, value] of values.entries()) {
    if (value.isPositive()) {
      income = work.keep(income.plus(value.times(work.power(reinvestGrowth, ratio(last - period)))));
    } else if (value.isNegative()) {
      payments = work.keep(payments.minus(value.dividedBy(work.power(financeGrowth, ratio(period)))));
    }
  }
  if (income.isZero() || payments.isZero()) {
    throw new DivisionByZeroError('MIRR needs at least one positive and one negative value');
  }
  return work.power(income.dividedBy(payments), ratio(1, last)).minus(1);
}

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

/** A Decimal builtin whose body works on exact fractions inside one `Work`. */
function exact(
  name: string,
  body: (work: Work, args: readonly Decimal[]) => Rational,
): { readonly variadic: (args: readonly Decimal[], env: DecimalEnv) => Decimal } {
  return {
    variadic: (args, env) => {
      const work = new Work(name, env);
      return work.settle(body(work, args));
    },
  };
}

/** The argument at `index` as a fraction, or `fallback` when it is left out. */
function optional(args: readonly Decimal[], index: number, fallback: Rational = ZERO): Rational {
  return args[index]?.toRational() ?? fallback;
}

/** Argument `index` as a fraction. */
function at(args: readonly Decimal[], index: number): Rational {
  return argument(args, index).toRational();
}

export const financialDecimal: DecimalTable<typeof financialNames> = {
  PV: exact('PV', (work, args) => {
    const rate = at(args, 0);
    const nper = at(args, 1);
    const pmt = at(args, 2);
    return presentValue(work, rate, nper, pmt, optional(args, 3), startFlag(args[4]?.toRational()));
  }),
  FV: exact('FV', (work, args) => {
    const rate = at(args, 0);
    const nper = at(args, 1);
    const pmt = at(args, 2);
    return futureValue(work, rate, nper, pmt, optional(args, 3), startFlag(args[4]?.toRational()));
  }),
  PMT: exact('PMT', (work, args) => {
    const rate = at(args, 0);
    const nper = at(args, 1);
    const pv = at(args, 2);
    return payment(work, rate, nper, pv, optional(args, 3), startFlag(args[4]?.toRational()));
  }),
  NPER: exact('NPER', (work, args) => {
    const rate = at(args, 0);
    const pmt = at(args, 1);
    const pv = at(args, 2);
    const fv = optional(args, 3);
    if (rate.isZero()) {
      if (pmt.isZero()) throw new ExcelError('#NUM!', 'NPER has no answer with rate 0 and pmt 0');
      return pv.plus(fv).dividedBy(pmt).negated();
    }
    const paid = pmt.times(ONE.plus(rate.times(startFlag(args[4]?.toRational()))));
    const denominator = paid.plus(pv.times(rate));
    if (denominator.isZero()) throw new ExcelError('#NUM!', 'NPER: the payments never reach the future value');
    const growth = paid.minus(fv.times(rate)).dividedBy(denominator);
    if (!growth.isPositive() || !ONE.plus(rate).isPositive()) {
      throw new ExcelError('#NUM!', 'NPER: the payments never reach the future value');
    }
    return work.logarithm(growth, ONE.plus(rate));
  }),
  IPMT: exact('IPMT', (work, args) => {
    const rate = at(args, 0);
    const per = at(args, 1);
    const nper = at(args, 2);
    const pv = at(args, 3);
    checkPer('IPMT', per, nper);
    const type = startFlag(args[5]?.toRational());
    return interestPart(work, rate, per, payment(work, rate, nper, pv, optional(args, 4), type), pv, type);
  }),
  PPMT: exact('PPMT', (work, args) => {
    const rate = at(args, 0);
    const per = at(args, 1);
    const nper = at(args, 2);
    const pv = at(args, 3);
    checkPer('PPMT', per, nper);
    const type = startFlag(args[5]?.toRational());
    const pmt = payment(work, rate, nper, pv, optional(args, 4), type);
    return pmt.minus(interestPart(work, rate, per, pmt, pv, type));
  }),
  CUMIPMT: exact('CUMIPMT', (work, args) => {
    const range = cumulative(work, 'CUMIPMT', args);
    const count = range.last.minus(range.first).plus(1);
    return range.pmt.times(count).minus(principalBetween(work, range.rate, range.pv, range));
  }),
  CUMPRINC: exact('CUMPRINC', (work, args) => {
    const range = cumulative(work, 'CUMPRINC', args);
    return principalBetween(work, range.rate, range.pv, range);
  }),
  ISPMT: exact('ISPMT', (_work, args) => {
    const rate = at(args, 0);
    const per = at(args, 1);
    const nper = at(args, 2);
    const pv = at(args, 3);
    return evenPrincipalInterest(rate, per, nper, pv);
  }),
  // The rate is a typed value, so it leads the list; the values follow, arrays row by row (`../lists.ts`).
  NPV: exactList(
    'NPV',
    isDecimal,
    exact('NPV', (work, args) => {
      const rate = at(args, 0);
      const discount = ONE.plus(rate);
      if (discount.isZero()) throw new DivisionByZeroError('NPV divides by 1 + rate, which is 0');
      // Horner from the last value: each step discounts everything after it by one more period.
      let total = ZERO;
      for (let index = args.length - 1; index >= 1; index--) {
        total = work.keep(total.plus(argument(args, index).toRational()).dividedBy(discount));
      }
      return total;
    }),
  ),
  EFFECT: exact('EFFECT', (work, args) => {
    const nominal = at(args, 0);
    const npery = at(args, 1);
    const n = truncate(npery);
    if (!nominal.isPositive() || n.lt(ONE)) throw new ExcelError('#NUM!', 'EFFECT needs nominal_rate > 0 and npery >= 1');
    return work.power(ONE.plus(nominal.dividedBy(n)), n).minus(1);
  }),
  NOMINAL: exact('NOMINAL', (work, args) => {
    const effect = at(args, 0);
    const npery = at(args, 1);
    const n = truncate(npery);
    if (!effect.isPositive() || n.lt(ONE)) throw new ExcelError('#NUM!', 'NOMINAL needs effect_rate > 0 and npery >= 1');
    return n.times(work.power(ONE.plus(effect), n.inverse()).minus(1));
  }),
  PDURATION: exact('PDURATION', (work, args) => {
    const rate = at(args, 0);
    const pv = at(args, 1);
    const fv = at(args, 2);
    if (!rate.isPositive() || !pv.isPositive() || !fv.isPositive()) {
      throw new ExcelError('#NUM!', 'PDURATION needs rate, pv and fv above 0');
    }
    return work.logarithm(fv.dividedBy(pv), ONE.plus(rate));
  }),
  RRI: exact('RRI', (work, args) => {
    const nper = at(args, 0);
    const pv = at(args, 1);
    const fv = at(args, 2);
    if (!nper.isPositive() || pv.isZero() || fv.dividedBy(pv).isNegative()) {
      throw new ExcelError('#NUM!', 'RRI needs nper > 0, pv other than 0, and pv and fv of one sign');
    }
    return work.power(fv.dividedBy(pv), nper.inverse()).minus(1);
  }),
  SLN: exact('SLN', (_work, args) => {
    const cost = at(args, 0);
    const salvage = at(args, 1);
    const life = at(args, 2);
    return straightLine(cost, salvage, life);
  }),
  SYD: exact('SYD', (_work, args) => {
    const cost = at(args, 0);
    const salvage = at(args, 1);
    const life = at(args, 2);
    const per = at(args, 3);
    return sumOfYears(cost, salvage, life, per);
  }),
  DB: exact('DB', db),
  DDB: exact('DDB', ddb),
  VDB: exact('VDB', vdb),
  DOLLARDE: exact('DOLLARDE', (_work, args) => {
    const dollar = at(args, 0);
    const fraction = at(args, 1);
    return fractionalToDecimal(dollar, fraction);
  }),
  DOLLARFR: exact('DOLLARFR', (_work, args) => {
    const dollar = at(args, 0);
    const fraction = at(args, 1);
    return decimalToFractional(dollar, fraction);
  }),
  // Exact: a product of `1 + rate` terms always terminates.
  MIRR: {
    arrays: (args, env) => {
      const work = new Work('MIRR', env);
      const values = numbersOf(arrayOf(args[0], isDecimal)).map(value => value.toRational());
      const finance = valueOf(args[1], isDecimal).toRational();
      const reinvest = valueOf(args[2], isDecimal).toRational();
      return work.settle(modifiedRate(work, values, finance, reinvest));
    },
  },
  FVSCHEDULE: {
    arrays: args => {
      const principal = valueOf(args[0], isDecimal).toRational();
      const rates = onlyNumbers('FVSCHEDULE', arrayOf(args[1], isDecimal)).values.map(rate => rate.toRational());
      return scheduleValue(principal, rates).toDecimal();
    },
  },
};
