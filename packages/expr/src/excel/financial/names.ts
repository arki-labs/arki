/**
 * Financial functions of the Excel language: names, arities and step costs,
 * no numeric code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `pmt` reads as `PMT`.
 *
 * Excel's sign rule holds in every one: money paid out is negative, money
 * received is positive. `type` 0 (the default) puts a payment at the end of
 * its period; any other value puts it at the start.
 */
import type { Node } from '../../ast.js';
import type { ExcelNames } from '../tables.js';

/**
 * VDB walks its periods one by one (the switch from declining balance to
 * straight line is found only by walking them), so a call counts one step
 * per period up to `end_period`, rounded up. `end_period <= life` or the call
 * is #NUM!, so a literal `life` bounds an `end_period` that is not a literal.
 * With neither a literal, the walk has no bound before the call runs, and the
 * call counts more steps than any budget holds.
 */
function vdbPeriodCost(args: readonly Node[]): number {
  return literalPeriods(args[4]) ?? literalPeriods(args[2]) ?? Number.MAX_SAFE_INTEGER;
}

/** A literal period count, rounded up as the walk does; `undefined` for any other node. */
function literalPeriods(node: Node | undefined): number | undefined {
  if (node?.kind !== 'number') return undefined;
  const periods = Math.ceil(Number(node.raw));
  return Number.isSafeInteger(periods) ? Math.max(periods, 0) : Number.MAX_SAFE_INTEGER;
}

export const financialNames = {
  /** `PV(rate, nper, pmt, [fv], [type])`: the present value of a loan or investment. */
  PV: { arity: [3, 5] },
  /** `FV(rate, nper, pmt, [pv], [type])`: the future value of an investment. */
  FV: { arity: [3, 5] },
  /** `PMT(rate, nper, pv, [fv], [type])`: the payment per period. */
  PMT: { arity: [3, 5] },
  /** `NPER(rate, pmt, pv, [fv], [type])`: the number of periods. */
  NPER: { arity: [3, 5] },
  /** `IPMT(rate, per, nper, pv, [fv], [type])`: the interest part of payment `per`. */
  IPMT: { arity: [4, 6] },
  /** `PPMT(rate, per, nper, pv, [fv], [type])`: the principal part of payment `per`. */
  PPMT: { arity: [4, 6] },
  /** `CUMIPMT(rate, nper, pv, start_period, end_period, type)`: the interest paid between two periods. */
  CUMIPMT: { arity: 6 },
  /** `CUMPRINC(rate, nper, pv, start_period, end_period, type)`: the principal paid between two periods. */
  CUMPRINC: { arity: 6 },
  /** `RATE(nper, pmt, pv, [fv], [type], [guess])`: the rate per period, found by iteration. */
  RATE: { arity: [3, 6], cost: 20 },
  /** `ISPMT(rate, per, nper, pv)`: the interest of period `per` (counted from 0) of an even-principal loan. */
  ISPMT: { arity: 4 },
  /** `NPV(rate, value1, …)`: the net present value; the first value is discounted one full period. */
  NPV: { arity: [2, 255] },
  /** `EFFECT(nominal_rate, npery)`: the effective annual rate. */
  EFFECT: { arity: 2 },
  /** `NOMINAL(effect_rate, npery)`: the nominal annual rate. */
  NOMINAL: { arity: 2 },
  /** `PDURATION(rate, pv, fv)`: the periods an investment takes to reach `fv`. */
  PDURATION: { arity: 3 },
  /** `RRI(nper, pv, fv)`: the equivalent rate of growth per period. */
  RRI: { arity: 3 },
  /** `SLN(cost, salvage, life)`: straight-line depreciation per period. */
  SLN: { arity: 3 },
  /** `SYD(cost, salvage, life, per)`: sum-of-years'-digits depreciation. */
  SYD: { arity: 4 },
  /** `DB(cost, salvage, life, period, [month])`: fixed-declining-balance depreciation. */
  DB: { arity: [4, 5] },
  /** `DDB(cost, salvage, life, period, [factor])`: double-declining-balance depreciation. */
  DDB: { arity: [4, 5] },
  /** `VDB(cost, salvage, life, start_period, end_period, [factor], [no_switch])`: declining balance over a span. */
  VDB: { arity: [5, 7], cost: 20, extraCost: vdbPeriodCost },
  /** `DOLLARDE(fractional_dollar, fraction)`: a price such as 1.02 (1 and 2/16) as a decimal number. */
  DOLLARDE: { arity: 2 },
  /** `DOLLARFR(decimal_dollar, fraction)`: a decimal price as a fractional one. */
  DOLLARFR: { arity: 2 },
} as const satisfies ExcelNames;
