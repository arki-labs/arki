/**
 * Shape statistics (skewness, kurtosis) and the geometric and harmonic means.
 *
 * Each is checked three ways: against Excel's documented examples, against an
 * exact computation in `Rational` (kurtosis and the square of skewness are
 * rational functions of the data; so is the harmonic mean), and on its edges.
 */
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { Rational } from './rational.js';
import type { VarianceOptions } from './stats.js';
import { nthRoot } from './decimal-math.js';
import { EmptyDataError, InvalidArgumentError } from './errors.js';
import { createRandom } from './random.js';
import { ratio } from './rational.js';
import { geometricMean, harmonicMean, kurtosis, skewness } from './stats.js';

const relative = (got: number, want: number): number => Math.abs(got - want) / Math.abs(want);

/** A one-shot iterable, to show the input is read once. */
function* values(): Generator<number> {
  yield* [4, 5, 8, 7, 11, 4, 3];
}

describe("Excel's documented examples", () => {
  const data = [3, 4, 5, 2, 3, 4, 5, 6, 4, 7];
  const positive = [4, 5, 8, 7, 11, 4, 3];

  // https://support.microsoft.com/en-us/office/skew-function-bdf49d86-b1ef-4804-a046-28eaea69c9fa
  it('SKEW(3,4,5,2,3,4,5,6,4,7) = 0.359543', () => expect(skewness(data).toFixed(6)).toBe('0.359543'));
  // https://support.microsoft.com/en-us/office/skew-p-function-76530a5c-99b9-48a1-8392-26632d542fcb
  it('SKEW.P(3,4,5,2,3,4,5,6,4,7) = 0.303193', () => expect(skewness(data, { ddof: 0 }).toFixed(6)).toBe('0.303193'));
  // https://support.microsoft.com/en-us/office/kurt-function-bc3a265c-5da4-4dcb-b7fd-c237789095ab
  it('KURT(3,4,5,2,3,4,5,6,4,7) = -0.151799637', () => expect(kurtosis(data).toFixed(9)).toBe('-0.151799637'));
  // https://support.microsoft.com/en-us/office/geomean-function-db1ac48d-25a5-40a0-ab83-0b38980e40d5
  it('GEOMEAN(4,5,8,7,11,4,3) = 5.476987', () => expect(geometricMean(positive).toFixed(6)).toBe('5.476987'));
  // https://support.microsoft.com/en-us/office/harmean-function-5efd9184-fab5-42f9-b1d3-57883a1d3bc6
  it('HARMEAN(4,5,8,7,11,4,3) = 5.028376', () => expect(harmonicMean(positive).toFixed(6)).toBe('5.028376'));
});

/** Exact central moments m2, m3, m4 (divided by n) of integer data, as rationals. */
function exactMoments(data: readonly number[]): { m2: Rational; m3: Rational; m4: Rational } {
  const n = data.length;
  const mean = data.reduce((total, value) => total.plus(value), ratio(0)).dividedBy(n);
  let m2 = ratio(0);
  let m3 = ratio(0);
  let m4 = ratio(0);
  for (const value of data) {
    const d = ratio(value).minus(mean);
    const d2 = d.times(d);
    m2 = m2.plus(d2);
    m3 = m3.plus(d2.times(d));
    m4 = m4.plus(d2.times(d2));
  }
  return { m2: m2.dividedBy(n), m3: m3.dividedBy(n), m4: m4.dividedBy(n) };
}

function randomIntegers(seed: number): number[] {
  const random = createRandom(seed);
  const n = random.int(4, 60);
  // Skewed data: squares of uniform integers, shifted so some are negative.
  return Array.from({ length: n }, () => random.int(0, 300) ** 2 - 20_000);
}

describe('against exact rational arithmetic', () => {
  it('kurtosis, both estimators, to 1e-13', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const data = randomIntegers(seed);
      const n = data.length;
      const { m2, m4 } = exactMoments(data);
      const g2 = m4.dividedBy(m2.times(m2)).minus(3);
      const sample = g2
        .times(n + 1)
        .plus(6)
        .times(n - 1)
        .dividedBy((n - 2) * (n - 3));
      expect(relative(kurtosis(data, { ddof: 0 }), g2.toNumber())).toBeLessThan(1e-13);
      expect(relative(kurtosis(data), sample.toNumber())).toBeLessThan(1e-13);
    }
  });

  it('skewness: its square is the rational m3² / m2³, its sign that of m3', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const data = randomIntegers(seed);
      const n = data.length;
      const { m2, m3 } = exactMoments(data);
      const g1Squared = m3.times(m3).dividedBy(m2.pow(3));
      const population = skewness(data, { ddof: 0 });
      expect(Math.sign(population)).toBe(m3.sign());
      expect(relative(population ** 2, g1Squared.toNumber())).toBeLessThan(2e-13);
      const sampleSquared = g1Squared.times(n * (n - 1)).dividedBy((n - 2) * (n - 2));
      expect(relative(skewness(data) ** 2, sampleSquared.toNumber())).toBeLessThan(2e-13);
    }
  });

  it('harmonic mean to 2 ulp', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const data = randomIntegers(seed).map(value => value + 20_001);
      const reciprocals = data.reduce((total, value) => total.plus(ratio(1, value)), ratio(0));
      const exact = ratio(data.length).dividedBy(reciprocals).toNumber();
      expect(relative(harmonicMean(data), exact)).toBeLessThan(4.5e-16);
    }
  });

  it('geometric mean to 2 ulp against a 40-digit decimal root of the exact product', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const data = randomIntegers(seed).map(value => value + 20_001);
      const product = data.reduce((total, value) => total * BigInt(value), 1n);
      const exact = nthRoot(product.toString(), data.length, { scale: 40, rounding: 'halfEven' }).toNumber();
      expect(relative(geometricMean(data), exact)).toBeLessThan(4.5e-16);
    }
  });
});

describe('edges', () => {
  it('data far from 0 keep their skewness: the rounding of the mean is corrected', () => {
    // 1e9 + uniform noise of width 1e6 (seeded), skewness about −0.0028; Python fractions give
    // m3 / m2^1.5 = −0.00283178021287804971 for this exact sequence of doubles.
    let state = 7;
    const data = Array.from({ length: 1000 }, () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return 1e9 + (state / 2_147_483_648 - 0.5) * 1e6;
    });
    expect(relative(skewness(data, { ddof: 0 }), -0.002_831_780_212_878_05)).toBeLessThan(1e-12);
  });

  it('symmetric data has zero skewness, and the shape ignores location and scale', () => {
    expect(skewness([1, 2, 3, 4, 5])).toBe(0);
    expect(Object.is(skewness([-3, 0, 3]), -0)).toBe(false);
    const data = [1, 2, 2, 3, 9];
    const moved = data.map(value => value * 1e290 + 5e290);
    expect(relative(skewness(moved), skewness(data))).toBeLessThan(1e-13);
    expect(relative(kurtosis(moved), kurtosis(data))).toBeLessThan(1e-13);
    expect(skewness(data.map(value => -value))).toBeCloseTo(-skewness(data), 14);
  });

  it('data near the double range does not overflow', () => {
    expect(Number.isFinite(skewness([1e308, -1e308, 1.5e308]))).toBe(true);
    // Here x − mean itself overflows (1.7e308 + 5.7e307); the halves do not.
    expect(
      relative(skewness([1.7e308, -1.7e308, -1.7e308], { ddof: 0 }), skewness([1, -1, -1], { ddof: 0 })),
    ).toBeLessThan(1e-15);
    expect(Number.isFinite(kurtosis([1e308, -1e308, 1.5e308, 0]))).toBe(true);
    expect(geometricMean([1e300, 1e300, 1e-300])).toBeCloseTo(1e100, -86);
    expect(relative(geometricMean([1e308, 1e308]), 1e308)).toBeLessThan(3e-16);
    expect(relative(geometricMean([5e-324, 5e-324]), 5e-324)).toBe(0);
    expect(relative(geometricMean([2 ** -1074, 2 ** 1023]), 2 ** -25.5)).toBeLessThan(3e-16);
    // The running product of 400 values of 1e±100 leaves the double range many times over.
    expect(relative(geometricMean(Array.from({ length: 400 }, () => 1e100)), 1e100)).toBeLessThan(3e-16);
    expect(relative(geometricMean(Array.from({ length: 400 }, () => 1e-100)), 1e-100)).toBeLessThan(3e-16);
    expect(geometricMean([7])).toBe(7);
    expect(harmonicMean([7])).toBe(7);
  });

  it('needs enough values: 3 for sample skewness, 4 for sample kurtosis, 1 otherwise', () => {
    expect(() => skewness([1, 2])).toThrow(EmptyDataError);
    expect(skewness([1, 2, 4])).toBeTypeOf('number');
    expect(() => kurtosis([1, 2, 4])).toThrow(EmptyDataError);
    expect(kurtosis([1, 2, 4, 8])).toBeTypeOf('number');
    expect(() => skewness([], { ddof: 0 })).toThrow(EmptyDataError);
    expect(() => kurtosis([], { ddof: 0 })).toThrow(EmptyDataError);
    expect(() => geometricMean([])).toThrow(EmptyDataError);
    expect(() => harmonicMean([])).toThrow(EmptyDataError);
  });

  it('constant data has no shape', () => {
    expect(() => skewness([0.1, 0.1, 0.1])).toThrow(InvalidArgumentError);
    expect(() => kurtosis([2, 2, 2, 2], { ddof: 0 })).toThrow(InvalidArgumentError);
    expect(() => skewness([5], { ddof: 0 })).toThrow(InvalidArgumentError);
  });

  it('the means need positive values', () => {
    expect(() => geometricMean([1, 0, 2])).toThrow(InvalidArgumentError);
    expect(() => geometricMean([1, -2])).toThrow(InvalidArgumentError);
    expect(() => harmonicMean([1, 0])).toThrow(InvalidArgumentError);
    expect(() => harmonicMean([3, -1])).toThrow(InvalidArgumentError);
  });

  it('reject non-finite values, a bad ddof, and read any iterable once', () => {
    expect(() => skewness([1, 2, Number.NaN])).toThrow(InvalidArgumentError);
    expect(() => geometricMean([1, Infinity])).toThrow(InvalidArgumentError);
    // @ts-expect-error -- ddof is 0 or 1
    expect(() => kurtosis([1, 2, 3, 4], { ddof: 2 })).toThrow(InvalidArgumentError);
    expect(geometricMean(values())).toBe(geometricMean([4, 5, 8, 7, 11, 4, 3]));
    expect(skewness(values())).toBe(skewness([4, 5, 8, 7, 11, 4, 3]));
  });
});

describe('types', () => {
  it('take an iterable of numbers and return a number', () => {
    expectTypeOf(skewness).toEqualTypeOf<(values: Iterable<number>, options?: VarianceOptions) => number>();
    expectTypeOf(kurtosis).toEqualTypeOf<(values: Iterable<number>, options?: VarianceOptions) => number>();
    expectTypeOf(geometricMean).toEqualTypeOf<(values: Iterable<number>) => number>();
    expectTypeOf(harmonicMean).toEqualTypeOf<(values: Iterable<number>) => number>();
  });
});
