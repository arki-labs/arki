/**
 * Float implementations of the financial functions. The type requires one for every name.
 *
 * One time-value-of-money equation runs through PV, FV, PMT, NPER, IPMT,
 * PPMT, CUMIPMT, CUMPRINC and RATE, on Excel's sign rule (money paid out is
 * negative):
 *
 *   pv·(1+rate)^nper + pmt·(1 + rate·type)·((1+rate)^nper − 1)/rate + fv = 0
 *
 * `(1+rate)^n` and `(1+rate)^n − 1` go through `log1p` and `expm1`, so a small
 * monthly rate keeps all its digits over hundreds of periods.
 */
import { ConvergenceError, DivisionByZeroError } from '@arki/math/errors';
import { internalRateOfReturn } from '@arki/math/finance/float';

import type { ArrayArgument } from '../../arrays.js';
import type { FloatTable } from '../tables.js';
import type { financialNames } from './names.js';
import { ExcelError } from '../errors.js';
import { listOf } from '../lists.js';
import { arrayOf, isNumber, numbersOf, onlyNumbers, valueOf } from '../math-trig/arrays.js';

/** Excel's `type`: 0 is the end of the period, any other value the start. */
function startFlag(type: number): 0 | 1 {
  return type === 0 ? 0 : 1;
}

/** `(1 + rate)^n`. Through `log1p` above -100 %, where the base is positive. */
function growth(rate: number, n: number): number {
  return rate > -1 ? Math.exp(n * Math.log1p(rate)) : (1 + rate) ** n;
}

/** `(1 + rate)^n − 1`, without the cancellation a small rate would cause. */
function growthMinusOne(rate: number, n: number): number {
  return rate > -1 ? Math.expm1(n * Math.log1p(rate)) : (1 + rate) ** n - 1;
}

/** `-0` reads as `0`, as Excel shows it. */
function plain(value: number): number {
  return value + 0;
}

function futureValue(rate: number, nper: number, pmt: number, pv: number, type: 0 | 1): number {
  if (rate === 0) return -(pv + pmt * nper);
  return -(pv * growth(rate, nper) + (pmt * (1 + rate * type) * growthMinusOne(rate, nper)) / rate);
}

function presentValue(rate: number, nper: number, pmt: number, fv: number, type: 0 | 1): number {
  if (rate === 0) return -(fv + pmt * nper);
  return -(fv + (pmt * (1 + rate * type) * growthMinusOne(rate, nper)) / rate) / growth(rate, nper);
}

function payment(rate: number, nper: number, pv: number, fv: number, type: 0 | 1): number {
  if (nper === 0) throw new ExcelError('#NUM!', 'PMT needs nper other than 0');
  if (rate === 0) return -(pv + fv) / nper;
  return (-(pv * growth(rate, nper) + fv) * rate) / ((1 + rate * type) * growthMinusOne(rate, nper));
}

/** What is still owed right after payment `k` (`k = 0`: the loan itself). Positive for a loan taken. */
function balance(rate: number, k: number, pmt: number, pv: number, type: 0 | 1): number {
  return -futureValue(rate, k, pmt, pv, type) / (1 + rate * type);
}

/** The interest inside payment `per`: the period's rate on what was owed after the payment before. */
function interestPart(rate: number, per: number, pmt: number, pv: number, type: 0 | 1): number {
  // A payment at the start of period 1 comes before any interest.
  if (type === 1 && per === 1) return 0;
  return plain(-rate * balance(rate, per - 1, pmt, pv, type));
}

function checkPer(name: string, per: number, nper: number): void {
  if (per < 1 || per > nper) throw new ExcelError('#NUM!', `${name} needs per from 1 to nper, got ${per}`);
}

/** The checks CUMIPMT and CUMPRINC document, then the payment and the truncated period range. */
function cumulative(
  name: string,
  rate: number,
  nper: number,
  pv: number,
  startPeriod: number,
  endPeriod: number,
  type: number,
): { readonly pmt: number; readonly first: number; readonly last: number; readonly type: 0 | 1 } {
  if (rate <= 0 || nper <= 0 || pv <= 0) throw new ExcelError('#NUM!', `${name} needs rate, nper and pv above 0`);
  const first = Math.trunc(startPeriod);
  const last = Math.trunc(endPeriod);
  if (first < 1 || last < 1 || first > last) {
    throw new ExcelError('#NUM!', `${name} needs 1 <= start_period <= end_period`);
  }
  if (type !== 0 && type !== 1) throw new ExcelError('#NUM!', `${name} needs type 0 or 1, got ${type}`);
  return { pmt: payment(rate, nper, pv, 0, type), first, last, type };
}

/**
 * The principal repaid over payments `first..last` (negative for a loan
 * taken): the balance after them minus the balance before. Factored as
 * `(pv + c)·(1+rate)^(first−1)·((1+rate)^n − 1)/(1 + rate·type)`, with
 * `c = pmt·(1 + rate·type)/rate`, so the two balances never cancel. A first
 * payment at the start of period 1 carries no interest: all of it is principal.
 */
function principalBetween(rate: number, pv: number, range: ReturnType<typeof cumulative>): number {
  const { pmt, type, last } = range;
  if (type === 1 && range.first === 1) {
    return last === 1 ? pmt : pmt + principalBetween(rate, pv, { ...range, first: 2 });
  }
  const carried = pv + (pmt * (1 + rate * type)) / rate;
  const n = last - range.first + 1;
  return (carried * growth(rate, range.first - 1) * growthMinusOne(rate, n)) / (1 + rate * type);
}

// ---------------------------------------------------------------------------
// RATE: Newton from the guess, then a bracketed bisection
// ---------------------------------------------------------------------------

const RATE_ITERATIONS = 100;
const RATE_TOLERANCE = 1e-10;

/** The equation's left side at `rate`, and the size of its terms (to judge a root against). */
function annuityTerms(
  rate: number,
  nper: number,
  pmt: number,
  pv: number,
  fv: number,
  type: 0 | 1,
): { readonly value: number; readonly size: number } {
  const growing = pv * growth(rate, nper);
  const paid = rate === 0 ? pmt * nper : (pmt * (1 + rate * type) * growthMinusOne(rate, nper)) / rate;
  return { value: growing + paid + fv, size: Math.abs(growing) + Math.abs(paid) + Math.abs(fv) };
}

/** The derivative of the equation's left side in `rate`. */
function annuitySlope(rate: number, nper: number, pmt: number, pv: number, type: 0 | 1): number {
  if (rate === 0) return pv * nper + pmt * (type * nper + (nper * (nper - 1)) / 2);
  const g = growth(rate, nper);
  const gm1 = growthMinusOne(rate, nper);
  const dg = (nper * g) / (1 + rate);
  return pv * dg + pmt * ((type * gm1) / rate + ((1 + rate * type) * (dg * rate - gm1)) / (rate * rate));
}

function isRateRoot(rate: number, nper: number, pmt: number, pv: number, fv: number, type: 0 | 1): boolean {
  if (!(rate > -1) || !Number.isFinite(rate)) return false;
  const { value, size } = annuityTerms(rate, nper, pmt, pv, fv, type);
  return Number.isFinite(value) && Math.abs(value) <= RATE_TOLERANCE * size;
}

function newtonRate(
  guess: number,
  nper: number,
  pmt: number,
  pv: number,
  fv: number,
  type: 0 | 1,
): number | undefined {
  let rate = guess;
  for (let step = 0; step < RATE_ITERATIONS; step++) {
    const { value } = annuityTerms(rate, nper, pmt, pv, fv, type);
    const slope = annuitySlope(rate, nper, pmt, pv, type);
    if (!Number.isFinite(value) || !Number.isFinite(slope) || slope === 0) return undefined;
    const next = rate - value / slope;
    if (!(next > -1)) return undefined;
    if (Math.abs(next - rate) <= RATE_TOLERANCE * Math.max(1, Math.abs(next))) return next;
    rate = next;
  }
  return undefined;
}

/** Rates to look for a sign change between, from -99 % to 100 000 %. */
const RATE_GRID = [
  -0.99, -0.9, -0.5, -0.2, -0.1, -0.05, -0.01, 0, 0.001, 0.01, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 100, 1000,
] as const;

function bisectRate(guess: number, nper: number, pmt: number, pv: number, fv: number, type: 0 | 1): number | undefined {
  // Several roots: keep the bracket nearest the guess, as Newton from it would find.
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < RATE_GRID.length; index++) {
    const low = RATE_GRID[index - 1] ?? 0;
    const high = RATE_GRID[index] ?? 0;
    const atLow = annuityTerms(low, nper, pmt, pv, fv, type).value;
    const atHigh = annuityTerms(high, nper, pmt, pv, fv, type).value;
    if (!Number.isFinite(atLow) || !Number.isFinite(atHigh) || Math.sign(atLow) === Math.sign(atHigh)) continue;
    const distance = Math.min(Math.abs(low - guess), Math.abs(high - guess));
    if (distance < bestDistance) {
      bestIndex = index;
      bestDistance = distance;
    }
  }
  if (bestIndex === 0) return undefined;
  let low: number = RATE_GRID[bestIndex - 1] ?? 0;
  let high: number = RATE_GRID[bestIndex] ?? 0;
  const lowSign = Math.sign(annuityTerms(low, nper, pmt, pv, fv, type).value);
  for (let step = 0; step < 200 && high - low > Number.EPSILON * Math.max(1, Math.abs(low)); step++) {
    const middle = (low + high) / 2;
    if (Math.sign(annuityTerms(middle, nper, pmt, pv, fv, type).value) === lowSign) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/**
 * Excel stops after 20 Newton steps at 1e-7 and shows #NUM!. This solver takes
 * up to 100 steps, then bisects the bracket nearest the guess, and accepts a
 * rate only when the equation holds to 1e-10 of its terms: where Excel gives
 * up but a rate exists, it returns that rate.
 */
function rate(nper: number, pmt: number, pv: number, fv = 0, type = 0, guess = 0.1): number {
  if (nper <= 0) throw new ExcelError('#NUM!', `RATE needs nper above 0, got ${nper}`);
  const start = startFlag(type);
  const fromNewton = newtonRate(guess, nper, pmt, pv, fv, start);
  if (fromNewton !== undefined && isRateRoot(fromNewton, nper, pmt, pv, fv, start)) return plain(fromNewton);
  const fromBisection = bisectRate(guess, nper, pmt, pv, fv, start);
  if (fromBisection !== undefined && isRateRoot(fromBisection, nper, pmt, pv, fv, start)) return plain(fromBisection);
  throw new ConvergenceError('RATE found no rate that solves the payment equation', RATE_ITERATIONS);
}

// ---------------------------------------------------------------------------
// Depreciation
// ---------------------------------------------------------------------------

/** Excel's ROUND to 3 places of a rate in [0, 1]: snap to 15 digits first, then half up. */
function roundRate(value: number): number {
  return Math.round(Number((value * 1000).toPrecision(15))) / 1000;
}

/** Declining-balance depreciation of period `period`, never taking the value below `salvage`. */
function decliningTerm(cost: number, salvage: number, life: number, period: number, factor: number): number {
  const rate = Math.min(factor / life, 1);
  const before = rate === 1 ? (period === 1 ? cost : 0) : cost * (1 - rate) ** (period - 1);
  const after = cost * (1 - rate) ** period;
  return Math.max(after < salvage ? before - salvage : before * rate, 0);
}

/**
 * Declining balance with the switch to straight line, over `period` periods
 * of an asset with `remainingLife` periods left (the last period counts in
 * part when `period` is fractional). The switch comes when the straight line
 * over the remaining life gives more.
 */
function switchingTotal(
  cost: number,
  salvage: number,
  life: number,
  remainingLife: number,
  period: number,
  factor: number,
): number {
  const last = Math.ceil(period);
  let rest = cost - salvage;
  let straight: number | undefined;
  let total = 0;
  for (let i = 1; i <= last; i++) {
    let term: number;
    if (straight === undefined) {
      const declining = decliningTerm(cost, salvage, life, i, factor);
      const line = rest / (remainingLife - (i - 1));
      if (line > declining) {
        straight = line;
        term = line;
      } else {
        term = declining;
        rest -= declining;
      }
    } else {
      term = straight;
    }
    total += i === last ? term * (period + 1 - last) : term;
  }
  return total;
}

function vdb(
  cost: number,
  salvage: number,
  life: number,
  startPeriod: number,
  endPeriod: number,
  factor = 2,
  noSwitch = 0,
): number {
  if (startPeriod < 0 || endPeriod < startPeriod || endPeriod > life || cost < 0 || salvage > cost || factor <= 0) {
    throw new ExcelError('#NUM!', 'VDB needs 0 <= start_period <= end_period <= life, salvage <= cost and factor > 0');
  }
  const first = Math.floor(startPeriod);
  const last = Math.ceil(endPeriod);
  if (noSwitch !== 0) {
    let total = 0;
    for (let i = first + 1; i <= last; i++) {
      const term = decliningTerm(cost, salvage, life, i, factor);
      if (i === first + 1) total += term * (Math.min(endPeriod, first + 1) - startPeriod);
      else if (i === last) total += term * (endPeriod + 1 - last);
      else total += term;
    }
    return total;
  }
  // Whole periods first..last, minus the parts of the first and last periods outside the span.
  let outside = 0;
  if (startPeriod > first) {
    const value = cost - switchingTotal(cost, salvage, life, life, first, factor);
    outside += (startPeriod - first) * switchingTotal(value, salvage, life, life - first, 1, factor);
  }
  if (endPeriod < last) {
    const value = cost - switchingTotal(cost, salvage, life, life, last - 1, factor);
    outside += (last - endPeriod) * switchingTotal(value, salvage, life, life - last + 1, 1, factor);
  }
  const value = cost - switchingTotal(cost, salvage, life, life, first, factor);
  return switchingTotal(value, salvage, life, life - first, last - first, factor) - outside;
}

function db(cost: number, salvage: number, life: number, period: number, month = 12): number {
  const p = Math.trunc(period);
  const m = Math.trunc(month);
  if (cost <= 0 || salvage < 0 || salvage > cost || life <= 0 || p < 1 || m < 1 || m > 12) {
    throw new ExcelError('#NUM!', 'DB needs 0 <= salvage <= cost, cost and life above 0, period >= 1, month 1 to 12');
  }
  if (p > life + 1 || (m === 12 && p > life)) throw new ExcelError('#NUM!', `DB has no period ${p}`);
  const rate = roundRate(1 - (salvage / cost) ** (1 / life));
  const firstYear = (cost * rate * m) / 12;
  if (p === 1) return firstYear;
  // The value at the start of period p: each full period keeps (1 - rate) of it.
  const before = (cost - firstYear) * (1 - rate) ** (p - 2);
  return p <= life ? before * rate : (before * rate * (12 - m)) / 12;
}

function ddb(cost: number, salvage: number, life: number, period: number, factor = 2): number {
  if (cost < 0 || salvage < 0 || salvage > cost || factor <= 0 || period < 1 || period > life) {
    throw new ExcelError('#NUM!', 'DDB needs 0 <= salvage <= cost, factor > 0 and 1 <= period <= life');
  }
  return decliningTerm(cost, salvage, life, period, factor);
}

// ---------------------------------------------------------------------------
// Fractional prices
// ---------------------------------------------------------------------------

/** Decimal digits of the fraction's denominator: 16 → 2, 10 → 1, 1 → 0 (`ceil(log10(fraction))`). */
function denominatorDigits(fraction: number): number {
  let digits = 0;
  for (let power = 1; power < fraction; power *= 10) digits++;
  return digits;
}

/** The truncated `fraction` both price functions take: #NUM! below 0, #DIV/0! from 0 to 1. */
function priceFraction(name: string, fraction: number): number {
  const whole = Math.trunc(fraction);
  if (whole < 0) throw new ExcelError('#NUM!', `${name} needs fraction >= 0, got ${fraction}`);
  if (whole === 0) throw new DivisionByZeroError(`${name} divides by the fraction ${fraction}, which truncates to 0`);
  return whole;
}

// ---------------------------------------------------------------------------
// Cash flows in an array: IRR, MIRR, FVSCHEDULE
// ---------------------------------------------------------------------------

/**
 * IRR(values, [guess = 0.1]). Excel takes at most 20 steps from the guess and
 * shows #NUM! when they do not settle. `internalRateOfReturn` takes up to 100
 * Newton steps, then bisects, and accepts a rate only when the net present
 * value is 0 to 1e-10 of its terms: where Excel gives up but a rate exists,
 * it returns that rate (the founder's rule for RATE). No sign change, fewer
 * than two values or no rate at all is #NUM!, as in Excel. TRUE and FALSE in
 * the values are ignored, as Microsoft documents.
 */
function irr(...args: (number | ArrayArgument<number>)[]): number {
  const values = numbersOf(arrayOf(args[0], isNumber));
  const guess = args[1] === undefined ? 0.1 : valueOf(args[1], isNumber);
  return internalRateOfReturn(values, { guess });
}

/**
 * MIRR(values, finance_rate, reinvest_rate): the income compounded to the
 * last period at `reinvest_rate`, against the payments discounted to the first
 * at `finance_rate`, as a rate over n − 1 periods. Without both a payment
 * and an income it is #DIV/0!, as in Excel; so is a rate of −100 %, which
 * Excel's formula divides by. TRUE and FALSE in the values are ignored.
 */
function mirr(...args: (number | ArrayArgument<number>)[]): number {
  const values = numbersOf(arrayOf(args[0], isNumber));
  const financeRate = valueOf(args[1], isNumber);
  const reinvestRate = valueOf(args[2], isNumber);
  if (financeRate === -1 || reinvestRate === -1) throw new DivisionByZeroError('MIRR divides by 1 + rate, which is 0');
  const last = values.length - 1;
  let income = 0;
  let payments = 0;
  for (const [period, value] of values.entries()) {
    if (value > 0) income += value * (1 + reinvestRate) ** (last - period);
    else if (value < 0) payments -= value / (1 + financeRate) ** period;
  }
  if (income === 0 || payments === 0) {
    throw new DivisionByZeroError('MIRR needs at least one positive and one negative value');
  }
  return (income / payments) ** (1 / last) - 1;
}

/** FVSCHEDULE(principal, schedule): principal·(1 + r₁)·(1 + r₂)·…; a TRUE or FALSE rate is #VALUE!. */
function fvSchedule(...args: (number | ArrayArgument<number>)[]): number {
  let value = valueOf(args[0], isNumber);
  for (const rate of onlyNumbers('FVSCHEDULE', arrayOf(args[1], isNumber)).values) value *= 1 + rate;
  return value;
}

export const financialFloat: FloatTable<typeof financialNames> = {
  PV: (rate, nper, pmt, fv = 0, type = 0) => presentValue(rate, nper, pmt, fv, startFlag(type)),
  FV: (rate, nper, pmt, pv = 0, type = 0) => futureValue(rate, nper, pmt, pv, startFlag(type)),
  PMT: (rate, nper, pv, fv = 0, type = 0) => payment(rate, nper, pv, fv, startFlag(type)),
  NPER: (rate, pmt, pv, fv = 0, type = 0) => {
    if (rate === 0) {
      if (pmt === 0) throw new ExcelError('#NUM!', 'NPER has no answer with rate 0 and pmt 0');
      return -(pv + fv) / pmt;
    }
    const paid = pmt * (1 + rate * startFlag(type));
    const ratio = (paid - fv * rate) / (paid + pv * rate);
    if (!(ratio > 0)) throw new ExcelError('#NUM!', 'NPER: the payments never reach the future value');
    return Math.log(ratio) / Math.log1p(rate);
  },
  IPMT: (rate, per, nper, pv, fv = 0, type = 0) => {
    checkPer('IPMT', per, nper);
    const start = startFlag(type);
    return interestPart(rate, per, payment(rate, nper, pv, fv, start), pv, start);
  },
  PPMT: (rate, per, nper, pv, fv = 0, type = 0) => {
    checkPer('PPMT', per, nper);
    const start = startFlag(type);
    const pmt = payment(rate, nper, pv, fv, start);
    return pmt - interestPart(rate, per, pmt, pv, start);
  },
  CUMIPMT: (rate, nper, pv, startPeriod, endPeriod, type) => {
    const range = cumulative('CUMIPMT', rate, nper, pv, startPeriod, endPeriod, type);
    return range.pmt * (range.last - range.first + 1) - principalBetween(rate, pv, range);
  },
  CUMPRINC: (rate, nper, pv, startPeriod, endPeriod, type) =>
    principalBetween(rate, pv, cumulative('CUMPRINC', rate, nper, pv, startPeriod, endPeriod, type)),
  RATE: rate,
  ISPMT: (rate, per, nper, pv) => {
    if (nper === 0) throw new DivisionByZeroError('ISPMT divides by nper, which is 0');
    return plain(pv * rate * (per / nper - 1));
  },
  NPV: {
    arrays: (rateArg, ...args) => {
      const rate = valueOf(rateArg, isNumber);
      // The values: typed ones as written, arrays row by row with TRUE and FALSE ignored (`../lists.ts`).
      const values = listOf(args, isNumber, 'NPV');
      if (rate === -1) throw new DivisionByZeroError('NPV divides by 1 + rate, which is 0');
      // Horner from the last value: each step discounts everything after it by one more period.
      let total = 0;
      for (let index = values.length - 1; index >= 0; index--) total = (total + (values[index] ?? 0)) / (1 + rate);
      return total;
    },
  },
  EFFECT: (nominalRate, npery) => {
    const n = Math.trunc(npery);
    if (nominalRate <= 0 || n < 1) throw new ExcelError('#NUM!', 'EFFECT needs nominal_rate > 0 and npery >= 1');
    return Math.expm1(n * Math.log1p(nominalRate / n));
  },
  NOMINAL: (effectRate, npery) => {
    const n = Math.trunc(npery);
    if (effectRate <= 0 || n < 1) throw new ExcelError('#NUM!', 'NOMINAL needs effect_rate > 0 and npery >= 1');
    return n * Math.expm1(Math.log1p(effectRate) / n);
  },
  PDURATION: (rate, pv, fv) => {
    if (rate <= 0 || pv <= 0 || fv <= 0) throw new ExcelError('#NUM!', 'PDURATION needs rate, pv and fv above 0');
    return Math.log(fv / pv) / Math.log1p(rate);
  },
  RRI: (nper, pv, fv) => {
    if (nper <= 0 || pv === 0 || fv / pv < 0) {
      throw new ExcelError('#NUM!', 'RRI needs nper > 0, pv other than 0, and pv and fv of one sign');
    }
    return Math.expm1(Math.log(fv / pv) / nper);
  },
  SLN: (cost, salvage, life) => {
    if (life === 0) throw new DivisionByZeroError('SLN divides by life, which is 0');
    return (cost - salvage) / life;
  },
  SYD: (cost, salvage, life, per) => {
    if (life <= 0 || per <= 0 || per > life) throw new ExcelError('#NUM!', 'SYD needs life > 0 and 0 < per <= life');
    return ((cost - salvage) * (life - per + 1) * 2) / (life * (life + 1));
  },
  DB: db,
  DDB: ddb,
  VDB: vdb,
  DOLLARDE: (fractionalDollar, fraction) => {
    const denominator = priceFraction('DOLLARDE', fraction);
    const whole = Math.trunc(fractionalDollar);
    return whole + ((fractionalDollar - whole) * 10 ** denominatorDigits(denominator)) / denominator;
  },
  DOLLARFR: (decimalDollar, fraction) => {
    const denominator = priceFraction('DOLLARFR', fraction);
    const whole = Math.trunc(decimalDollar);
    return whole + ((decimalDollar - whole) * denominator) / 10 ** denominatorDigits(denominator);
  },
  IRR: { arrays: irr },
  MIRR: { arrays: mirr },
  FVSCHEDULE: { arrays: fvSchedule },
};
