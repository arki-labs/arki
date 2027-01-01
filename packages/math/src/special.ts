/**
 * Bessel functions of integer order over plain JS numbers: `besselJ` and
 * `besselY` (first and second kind) and the modified `besselI` and `besselK`.
 * Pure TypeScript, no platform APIs.
 *
 * Each takes the order first, as written in maths (J_n(x) is `besselJ(n, x)`).
 * The order is any integer up to `MAX_BESSEL_ORDER` in size; negative orders follow the reflection rules
 * (J_−n = (−1)^n J_n, Y_−n = (−1)^n Y_n, I_−n = I_n, K_−n = K_n). Bad
 * arguments throw `InvalidArgumentError`. Results never carry `-0`; a value
 * past the double range is `±Infinity`, and one below it is `0`.
 *
 * Methods: power series for x ≤ 2; Miller's backward recurrence, normalised by
 * J_0² + 2ΣJ_k² = 1 (all terms positive, so no cancellation) and by
 * I_0 + 2ΣI_k = e^x; the Neumann series for Y_0 and Y_1 from that same J
 * sequence; Hankel's asymptotic expansion for x ≥ 25 (J, Y) and for
 * x ≥ max(30, n²) (I); Steed's continued fraction for K_0 and K_1 above 2
 * (Thompson and Barnett, J. Comput. Phys. 64, 1986); forward recurrence where
 * it is stable (Y and K always, J below its turning point n < x).
 */

import { InvalidArgumentError, MATH_TYPE_ERROR_CODES, MathTypeError, ResourceLimitError } from './errors.js';

const EULER_GAMMA = 0.5772156649015329;
const TWO_OVER_PI = 2 / Math.PI;
const SERIES_TO = 2;
const HANKEL_FROM = 25;
const MODIFIED_ASYMPTOTIC_FROM = 30;
/**
 * Largest |n| the Bessel functions take. Their recurrences cost O(n) steps,
 * so a cap keeps one call bounded (100 000 steps is about a millisecond).
 */
export const MAX_BESSEL_ORDER = 100_000;
/** Backward recurrences rescale by this factor so no value or square overflows. */
const RESCALE = 1e100;
const MAX_TERMS = 10_000;
const EPS = Number.EPSILON / 2;

function noNegativeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function assertOrder(n: number): void {
  if (typeof n !== 'number') throw new MathTypeError(MATH_TYPE_ERROR_CODES.argumentType, 'n must be a number');
  if (!Number.isSafeInteger(n)) throw new InvalidArgumentError(`n must be a safe integer, got ${n}`);
  if (Math.abs(n) > MAX_BESSEL_ORDER) throw new ResourceLimitError(`|n| must be at most ${MAX_BESSEL_ORDER}, got ${n}`);
}

function assertPoint(x: number): void {
  if (typeof x !== 'number') throw new MathTypeError(MATH_TYPE_ERROR_CODES.argumentType, 'x must be a number');
  if (Number.isNaN(x)) throw new InvalidArgumentError('x must not be NaN');
}

function assertNonNegative(x: number, name: string): void {
  assertPoint(x);
  if (x < 0) throw new InvalidArgumentError(`${name} is defined for x ≥ 0 only (it is complex below), got ${x}`);
}

/** (−1)^n as a number. */
function parity(n: number): 1 | -1 {
  return n % 2 === 0 ? 1 : -1;
}

/** (x/2)^n / n!, as a product so it keeps its relative accuracy and underflows only when the result does. */
function leadingTerm(n: number, x: number): number {
  let term = 1;
  const half = x / 2;
  for (let i = 1; i <= n && term !== 0; i++) term *= half / i;
  return term;
}

/** Σ_k (±x²/4)^k / (k! (n+1)…(n+k)), the series of J_n (sign −1) or I_n (sign +1) after the leading term. */
function seriesSum(n: number, x: number, sign: 1 | -1): number {
  const z = (sign * x * x) / 4;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < MAX_TERMS; k++) {
    term *= z / (k * (n + k));
    const next = sum + term;
    if (next === sum) break;
    sum = next;
  }
  return sum;
}

// ---------------------------------------------------------------------------
// Hankel's asymptotic expansion
// ---------------------------------------------------------------------------

/** P(ν, x) and Q(ν, x) of Hankel's expansion, ν = order, summed until a term no longer counts or starts to grow. */
function hankelPQ(order: number, x: number): { p: number; q: number } {
  const mu = 4 * order * order;
  let term = 1;
  let p = 1;
  let q = 0;
  for (let k = 1; k < MAX_TERMS; k++) {
    const next = (term * (mu - (2 * k - 1) * (2 * k - 1))) / (k * 8 * x);
    if (Math.abs(next) > Math.abs(term) && k > 2) break;
    term = next;
    // Terms alternate in pairs: +t0, +t1, −t2, −t3, +t4, …
    const signed = (k >> 1) % 2 === 0 ? term : -term;
    if (k % 2 === 0) p += signed;
    else q += signed;
    if (Math.abs(term) < EPS * Math.max(Math.abs(p), Math.abs(q))) break;
  }
  return { p, q };
}

/**
 * J_ν(x) and Y_ν(x) for ν = 0 or 1 and x ≥ 25. cos and sin of x − (2ν+1)π/4
 * are expanded through cos x and sin x, so a large x is reduced exactly.
 */
function hankelJY(order: 0 | 1, x: number): { j: number; y: number } {
  const { p, q } = hankelPQ(order, x);
  const c = Math.cos(x);
  const s = Math.sin(x);
  // ω = x − π/4 (order 0) or x − 3π/4 (order 1), times √2.
  const cos = order === 0 ? c + s : s - c;
  const sin = order === 0 ? s - c : -s - c;
  const scale = Math.sqrt(1 / (Math.PI * x));
  return { j: scale * (p * cos - q * sin), y: scale * (p * sin + q * cos) };
}

// ---------------------------------------------------------------------------
// Miller's backward recurrence
// ---------------------------------------------------------------------------

/** An even start index far enough above both n and x that the recurrence has settled by the time it reaches n. */
function millerStart(n: number, x: number): number {
  const top = Math.max(n, x);
  return 2 * Math.ceil((top + 20 + Math.sqrt(60 * top)) / 2);
}

/**
 * Unnormalised values of J_k (sign −1) or I_k (sign +1) for k = 0 … start, by
 * f_{k−1} = (2k/x)·f_k − sign·f_{k+1}, from f_start = 1. For x > 2 one step
 * grows a value by at most a factor `start`, so rescaling every value above the
 * current one when it passes 1e100 keeps everything finite.
 */
function backward(start: number, x: number, sign: 1 | -1): Float64Array {
  const values = new Float64Array(start + 2);
  values[start] = 1;
  for (let k = start; k > 0; k--) {
    const next = ((2 * k) / x) * (values[k] ?? 0) + sign * (values[k + 1] ?? 0);
    values[k - 1] = next;
    if (Math.abs(next) > RESCALE) {
      for (let i = k - 1; i <= start; i++) values[i] = (values[i] ?? 0) / RESCALE;
    }
  }
  return values;
}

/**
 * The same recurrence without storing the sequence, for one wanted order `n`:
 * f_n is kept at the scale it was found at (`nShifts` rescales had happened),
 * so a large order cannot underflow while the values below it keep growing.
 * Returns f_n, f_0 and the sums Σ_{k≥1} f_k, Σ_{k≥1} f_k² and Σ_{k≥1} f_2k at
 * the final scale, after `shifts` rescales.
 */
function backwardScan(
  start: number,
  x: number,
  sign: 1 | -1,
  n: number,
): { value: number; nShifts: number; shifts: number; first: number; total: number; squares: number; even: number } {
  let above = 0;
  let current = 1;
  let value = n === start ? 1 : 0;
  let nShifts = 0;
  let shifts = 0;
  let total = 0;
  let squares = 0;
  let even = 0;
  for (let k = start; k > 0; k--) {
    total += current;
    squares += current * current;
    if (k % 2 === 0) even += current;
    const next = ((2 * k) / x) * current + sign * above;
    above = current;
    current = next;
    if (Math.abs(current) > RESCALE) {
      current /= RESCALE;
      above /= RESCALE;
      total /= RESCALE;
      squares /= RESCALE * RESCALE;
      even /= RESCALE;
      shifts++;
    }
    if (k - 1 === n) {
      value = current;
      nShifts = shifts;
    }
  }
  return { value, nShifts, shifts, first: current, total, squares, even };
}

/**
 * value · e^exponent · 1e100^shifts, applying e^exponent in steps of at most
 * e^300 and the shifts one at a time, each while the running product stays in
 * range. Every step rounds once, so the result keeps its relative accuracy
 * where a single exp of the summed logs would lose |log| ulps.
 */
function applyScale(value: number, exponent: number, shifts: number): number {
  let result = value;
  let rest = exponent;
  let pending = shifts;
  while ((rest !== 0 || pending !== 0) && result !== 0 && Number.isFinite(result)) {
    if (pending < 0 && (Math.abs(result) > 1 || rest <= 0)) {
      result /= RESCALE;
      pending++;
    } else if (pending > 0 && (Math.abs(result) < 1 || rest >= 0)) {
      result *= RESCALE;
      pending--;
    } else {
      const step = Math.max(-300, Math.min(300, rest));
      result *= Math.exp(step);
      rest -= step;
    }
  }
  return result;
}

/** J_0 … J_start at x > 2, normalised by J_0² + 2ΣJ_k² = 1 with the sign of J_0 + 2ΣJ_2k = 1. */
function besselJSequence(start: number, x: number): Float64Array {
  const values = backward(start, x, -1);
  let squares = 0;
  let even = 0;
  for (let k = start; k >= 1; k--) {
    const v = values[k] ?? 0;
    squares += v * v;
    if (k % 2 === 0) even += v;
  }
  const first = values[0] ?? 0;
  squares = first * first + 2 * squares;
  even = first + 2 * even;
  const scale = (even < 0 ? -1 : 1) / Math.sqrt(squares);
  for (let k = 0; k <= start; k++) values[k] = (values[k] ?? 0) * scale;
  return values;
}

// ---------------------------------------------------------------------------
// Order 0 and 1 of Y and K
// ---------------------------------------------------------------------------

/** Y_0 and Y_1 at 0 < x ≤ 2 from their power series (A&S 9.1.13 and 9.1.11). */
function seriesY01(x: number): { y0: number; y1: number } {
  const z = -(x * x) / 4;
  const log = Math.log(x / 2);
  const j0 = seriesSum(0, x, -1);
  const j1 = (x / 2) * seriesSum(1, x, -1);
  // Σ_{k≥1} H_k z^k / (k!)², and Σ_{k≥0} (ψ(k+1) + ψ(k+2)) z^k / (k!(k+1)!).
  let harmonic = 0;
  let term0 = 1;
  let sum0 = 0;
  let term1 = 1;
  let sum1 = 2 * (1 - EULER_GAMMA) - 1; // ψ(1) + ψ(2) = −2γ + 1
  for (let k = 1; k < MAX_TERMS; k++) {
    harmonic += 1 / k;
    term0 *= z / (k * k);
    term1 *= z / (k * (k + 1));
    const psi = 2 * (harmonic - EULER_GAMMA) + 1 / (k + 1);
    const next0 = sum0 + harmonic * term0;
    const next1 = sum1 + psi * term1;
    if (next0 === sum0 && next1 === sum1) break;
    sum0 = next0;
    sum1 = next1;
  }
  return {
    y0: TWO_OVER_PI * ((log + EULER_GAMMA) * j0 - sum0),
    y1: -TWO_OVER_PI / x + TWO_OVER_PI * log * j1 - (x / (2 * Math.PI)) * sum1,
  };
}

/** Y_0 and Y_1 at 2 < x < 25 from the Neumann series over a Miller J sequence (A&S 9.1.88 and 9.1.89). */
function neumannY01(x: number): { y0: number; y1: number } {
  const start = millerStart(1, x);
  const j = besselJSequence(start, x);
  let sum0 = 0;
  let sum1 = 0;
  for (let k = Math.floor(start / 2) - 1; k >= 1; k--) {
    const sign = k % 2 === 0 ? 1 : -1;
    sum0 += (sign * (j[2 * k] ?? 0)) / k;
    sum1 += (sign * (2 * k + 1) * (j[2 * k + 1] ?? 0)) / (k * (k + 1));
  }
  const log = Math.log(x / 2);
  const j0 = j[0] ?? 0;
  const j1 = j[1] ?? 0;
  return {
    y0: TWO_OVER_PI * ((log + EULER_GAMMA) * j0 - 2 * sum0),
    y1: -TWO_OVER_PI * (j0 / x - (log - 1 + EULER_GAMMA) * j1 + sum1),
  };
}

function besselY01(x: number): { y0: number; y1: number } {
  if (x <= SERIES_TO) return seriesY01(x);
  if (x < HANKEL_FROM) return neumannY01(x);
  return { y0: hankelJY(0, x).y, y1: hankelJY(1, x).y };
}

/** e^x·K_0(x) and e^x·K_1(x) for x > 0. */
function scaledK01(x: number): { k0: number; k1: number } {
  if (x <= SERIES_TO) {
    // A&S 9.6.13 and 9.6.11.
    const z = (x * x) / 4;
    const log = Math.log(x / 2);
    let term0 = 1;
    let i0 = 1;
    let sum0 = 0;
    let term1 = 1;
    let i1 = 1;
    let sum1 = 1 - 2 * EULER_GAMMA; // ψ(1) + ψ(2)
    let harmonic = 0;
    for (let k = 1; k < MAX_TERMS; k++) {
      harmonic += 1 / k;
      term0 *= z / (k * k);
      term1 *= z / (k * (k + 1));
      const next = i0 + term0;
      i0 = next;
      i1 += term1;
      sum0 += harmonic * term0;
      sum1 += (2 * (harmonic - EULER_GAMMA) + 1 / (k + 1)) * term1;
      if (term0 < EPS * i0) break;
    }
    const scale = Math.exp(x);
    return {
      k0: scale * (-(log + EULER_GAMMA) * i0 + sum0),
      k1: scale * (1 / x + log * (x / 2) * i1 - (x / 4) * sum1),
    };
  }
  // Steed's CF2 for order 0 (Numerical Recipes `bessik`, μ = 0).
  let b = 2 * (1 + x);
  let d = 1 / b;
  let delta = d;
  let h = d;
  let q1 = 0;
  let q2 = 1;
  const a1 = 0.25;
  let q = a1;
  let c = a1;
  let a = -a1;
  let s = 1 + q * delta;
  for (let i = 2; i < MAX_TERMS; i++) {
    a -= 2 * (i - 1);
    c = (-a * c) / i;
    const qNext = (q1 - b * q2) / a;
    q1 = q2;
    q2 = qNext;
    q += c * qNext;
    b += 2;
    d = 1 / (b + a * d);
    delta = (b * d - 1) * delta;
    h += delta;
    const step = q * delta;
    s += step;
    if (Math.abs(step / s) < EPS) break;
  }
  const k0 = Math.sqrt(Math.PI / (2 * x)) / s;
  return { k0, k1: (k0 * (x + 0.5 - a1 * h)) / x };
}

// ---------------------------------------------------------------------------
// Public functions
// ---------------------------------------------------------------------------

/** J_n(x) for n ≥ 0 and x > 0. */
function positiveJ(n: number, x: number): number {
  if (x <= SERIES_TO) return leadingTerm(n, x) * seriesSum(n, x, -1);
  if (x >= HANKEL_FROM && n <= x) {
    let previous = hankelJY(0, x).j;
    if (n === 0) return previous;
    let current = hankelJY(1, x).j;
    for (let k = 1; k < n; k++) [previous, current] = [current, ((2 * k) / x) * current - previous];
    return current;
  }
  const scan = backwardScan(millerStart(n, x), x, -1, n);
  const squares = scan.first * scan.first + 2 * scan.squares;
  const even = scan.first + 2 * scan.even;
  // J_n = f_n / √(Σ squares), with the sign of the even sum, and f_n's own scale put back.
  return (even < 0 ? -1 : 1) * applyScale(scan.value / Math.sqrt(squares), 0, scan.nShifts - scan.shifts);
}

/**
 * Bessel function of the first kind J_n(x), for integer order `n` and any
 * real `x` (`±Infinity` gives 0). Excel `BESSELJ(x, n)` is `besselJ(n, x)`.
 */
export function besselJ(n: number, x: number): number {
  assertOrder(n);
  assertPoint(x);
  const order = Math.abs(n);
  const sign = (n < 0 ? parity(order) : 1) * (x < 0 ? parity(order) : 1);
  const ax = Math.abs(x);
  if (ax === Infinity) return 0;
  if (ax === 0) return order === 0 ? 1 : 0;
  return noNegativeZero(sign * positiveJ(order, ax));
}

/**
 * Bessel function of the second kind Y_n(x), for integer order `n` and
 * `x ≥ 0`: Y_n(0) is `-Infinity` (`+Infinity` for a negative odd order), and
 * Y_n(Infinity) is 0. Excel `BESSELY(x, n)` is `besselY(n, x)`.
 */
export function besselY(n: number, x: number): number {
  assertOrder(n);
  assertNonNegative(x, 'besselY');
  const order = Math.abs(n);
  const sign = n < 0 ? parity(order) : 1;
  if (x === Infinity) return 0;
  if (x === 0) return sign * -Infinity;
  const { y0, y1 } = besselY01(x);
  if (order === 0) return noNegativeZero(y0);
  let previous = y0;
  let current = y1;
  for (let k = 1; k < order; k++) {
    [previous, current] = [current, ((2 * k) / x) * current - previous];
    // Below its turning point |Y_k| only grows, so once it overflows so does Y_n.
    if (!Number.isFinite(current)) return sign * -Infinity;
  }
  return noNegativeZero(sign * current);
}

/** I_n(x) for n ≥ 0 and x > 0. */
function positiveI(n: number, x: number): number {
  if (x <= SERIES_TO) return leadingTerm(n, x) * seriesSum(n, x, 1);
  if (x >= Math.max(MODIFIED_ASYMPTOTIC_FROM, n * n)) {
    // I_n(x) ~ e^x / √(2πx) · Σ (−1)^k a_k(n) / x^k.
    const mu = 4 * n * n;
    let term = 1;
    let sum = 1;
    for (let k = 1; k < MAX_TERMS; k++) {
      const next = (-term * (mu - (2 * k - 1) * (2 * k - 1))) / (k * 8 * x);
      if (Math.abs(next) > Math.abs(term) && k > 2) break;
      term = next;
      sum += term;
      if (Math.abs(term) < EPS * Math.abs(sum)) break;
    }
    // e^x split in two halves so it overflows only when the result does.
    const half = Math.exp(x / 2);
    return ((half * sum) / Math.sqrt(2 * Math.PI * x)) * half;
  }
  const scan = backwardScan(millerStart(n, Math.sqrt(80 * x)), x, 1, n);
  const total = scan.first + 2 * scan.total;
  // I_n = e^x · f_n / (f_0 + 2Σf_k), with f_n's own scale put back.
  return applyScale(scan.value / total, x, scan.nShifts - scan.shifts);
}

/**
 * Modified Bessel function of the first kind I_n(x), for integer order `n`
 * and any real `x`. Grows like e^|x|, so it overflows to `±Infinity` a little
 * past |x| = 709. Excel `BESSELI(x, n)` is `besselI(n, x)`.
 */
export function besselI(n: number, x: number): number {
  assertOrder(n);
  assertPoint(x);
  const order = Math.abs(n);
  const sign = x < 0 ? parity(order) : 1;
  const ax = Math.abs(x);
  if (ax === Infinity) return sign * Infinity;
  if (ax === 0) return order === 0 ? 1 : 0;
  return noNegativeZero(sign * positiveI(order, ax));
}

/**
 * Modified Bessel function of the second kind K_n(x), for integer order `n`
 * and `x ≥ 0`: K_n(0) is `Infinity`, and K_n decays like e^−x, underflowing
 * to 0 a little past x = 705. Excel `BESSELK(x, n)` is `besselK(n, x)`.
 */
export function besselK(n: number, x: number): number {
  assertOrder(n);
  assertNonNegative(x, 'besselK');
  const order = Math.abs(n);
  if (x === Infinity) return 0;
  if (x === 0) return Infinity;
  const { k0, k1 } = scaledK01(x);
  let previous = k0;
  let current = order === 0 ? k0 : k1;
  let shifts = 0;
  for (let k = 1; k < order; k++) {
    [previous, current] = [current, previous + ((2 * k) / x) * current];
    if (current > RESCALE) {
      previous /= RESCALE;
      current /= RESCALE;
      shifts++;
    }
  }
  return noNegativeZero(applyScale(current, -x, shifts));
}
