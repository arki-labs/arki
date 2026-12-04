// Speed of @arki/math against the number libraries most projects use.
// Run: `bun run bench` (explore) or `bun run bench --profile publish --write-readme`.
//
// Every `compare` group states a contract and is checked before timing: each
// ranked library must return the same normalized value for every input,
// including the boundary inputs listed. Libraries that keep a different
// promise are marked `differs` and shown without a ratio.

// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- loads the local module declaration for an untyped competitor
/// <reference path="./jstat.d.ts" />
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- loads the local module declaration for an untyped competitor
/// <reference path="./regression.d.ts" />

/* eslint-disable unicorn/require-number-to-fixed-digits-argument -- these are decimal.js / big.js / bignumber.js `toFixed()`: with no argument they print every digit in plain notation (unlike Number#toFixed), which the contracts rely on */
import Big from 'big.js';
import BigNumber from 'bignumber.js';
import { Complex as ComplexJs } from 'complex.js';
import { Decimal } from 'decimal.js';
import Fraction from 'fraction.js';
import jStat from 'jstat';
import {
  det,
  eigs,
  inv,
  lusolve,
  complex as mathComplex,
  divide as mathDivide,
  multiply as mathMultiply,
  pow as mathPow,
  sqrt as mathSqrt,
  transpose as mathTranspose,
  polynomialRoot,
  qr,
} from 'mathjs';
import {
  CholeskyDecomposition,
  EigenvalueDecomposition,
  Matrix,
  determinant as mlDeterminant,
  inverse as mlInverse,
  solve as mlSolve,
  QrDecomposition,
  SingularValueDecomposition,
} from 'ml-matrix';
import regression from 'regression';
import * as ss from 'simple-statistics';

import { compare, defineSuite, scenario } from '@arki/bench';
import { complex } from '@arki/math/complex';
import { decimal } from '@arki/math/decimal';
import {
  betaDistribution,
  gammaDistribution,
  hypergeometric,
  lognormal,
  negativeBinomial,
  normal,
  studentT,
  weibull,
} from '@arki/math/distributions';
import {
  choleskyDecompose,
  determinant,
  eigenDecompose,
  inverse,
  leastSquares,
  multiply,
  qrDecompose,
  singularValueDecompose,
  solve,
  symmetricEigenDecompose,
} from '@arki/math/linear-algebra';
import { cubicRoots } from '@arki/math/polynomial';
import { createRandom } from '@arki/math/random';
import { ratio } from '@arki/math/rational';
import { besselI, besselJ, besselK, besselY } from '@arki/math/special';
import {
  exponentialRegression,
  geometricMean,
  harmonicMean,
  kurtosis,
  linearRegression,
  mean,
  percentile,
  polynomialRegression,
  powerRegression,
  skewness,
  stddev,
} from '@arki/math/stats';

const SCALE = 10;
const SCALE_OPTIONS = { scale: SCALE, rounding: 'halfEven' } as const;

// Configured so every competitor keeps the same promise as @arki/math:
// decimal.js gets 100 significant digits (exact for every add/multiply below) and
// half-even rounding; big.js and bignumber.js round divisions once, at 10 places, half-even.
const Dec = Decimal.clone({ precision: 100, rounding: Decimal.ROUND_HALF_EVEN });
const Big10 = Big();
Big10.DP = SCALE;
Big10.RM = Big.roundHalfEven;
const BN10 = BigNumber.clone({ DECIMAL_PLACES: SCALE, ROUNDING_MODE: BigNumber.ROUND_HALF_EVEN });

/** Plain decimal text without trailing fraction zeros, and `0` for any zero. */
function plain(text: string): string {
  const trimmed = text.includes('.') ? text.replace(/0+$/u, '').replace(/\.$/u, '') : text;
  return /^-?0$/u.test(trimmed) ? '0' : trimmed;
}

/** Rounds to `digits` significant digits; magnitudes below 1e-12 count as 0. */
const significant =
  (digits: number) =>
  (value: number): string =>
    Math.abs(value) < 1e-12 ? '0' : value.toPrecision(digits);
const sig12 = significant(12);
const sig9 = significant(9);

type Pair = { a: string; b: string };
type Fractions = { a: readonly [bigint, bigint]; b: readonly [bigint, bigint] };

const LONG = '123456789012345678901234567890.123456789';

const sumPairs: readonly Pair[] = [
  { a: '1234.5678', b: '98.76' },
  { a: '0.1', b: '0.2' },
  { a: '-0.001', b: '0.001' },
  { a: '-98.76', b: '12.5' },
  { a: '99999999999999999999', b: '1' },
  { a: LONG, b: '0.000000001' },
  { a: '0', b: '0' },
];

const productPairs: readonly Pair[] = [
  { a: '1234.5678', b: '98.76' },
  { a: '0.1', b: '0.2' },
  { a: '-12.5', b: '0.08' },
  { a: LONG, b: '7.25' },
  { a: '0.000001', b: '-0.000001' },
  { a: '0', b: '98.76' },
];

const divisionPairs: readonly Pair[] = [
  { a: '1234.5678', b: '98.76' },
  { a: '1', b: '3' },
  { a: '-2', b: '3' },
  // Exact ties at the 11th place: half-even gives ...2 and ...4, half-up would give ...3 and ...4.
  { a: '0.00000000025', b: '1' },
  { a: '0.0000000007', b: '2' },
  { a: '-0.00000000025', b: '1' },
  { a: LONG, b: '7' },
  { a: '0', b: '5' },
];

const fractionPairs: readonly Fractions[] = [
  { a: [355n, 113n], b: [22n, 7n] },
  { a: [1n, 3n], b: [1n, 6n] },
  { a: [-1n, 2n], b: [1n, 2n] },
  { a: [-7n, 4n], b: [2n, 3n] },
  { a: [9_007_199_254_740_993n, 3n], b: [1n, 9_007_199_254_740_997n] },
  { a: [0n, 1n], b: [5n, 9n] },
];

/** Deterministic pseudo-random sequence (LCG), so the data is the same in every process. */
function seeded(count: number, seed: number): number[] {
  let state = seed;
  return Array.from({ length: count }, () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  });
}

// Five data sets of 1,000 numbers each, so every row in a statistics table does the same amount of work.
const datasets: readonly (readonly number[])[] = [
  Array.from({ length: 1000 }, (_, index) => Math.sin(index) * 1000),
  seeded(1000, 7).map(value => 1e9 + (value - 0.5) * 1e6),
  Array.from({ length: 1000 }, (_, index) => -(index % 97) - 0.5),
  Array.from({ length: 1000 }, () => 42.5),
  seeded(1000, 99).map(value => Math.round(value * 1e6) / 100),
];

// The data sets with spread (shape statistics are undefined for constant data), and positive
// data sets for the geometric and harmonic means.
const spreadDatasets = datasets.filter(xs => xs.some(value => value !== xs[0]));
const positiveDatasets: readonly (readonly number[])[] = [
  Array.from({ length: 1000 }, (_, index) => 1 + Math.abs(Math.sin(index)) * 1000),
  seeded(1000, 11).map(value => 1e9 + value * 1e6),
  seeded(1000, 13).map(value => 0.001 + value),
];

const fraction = ([numerator, denominator]: readonly [bigint, bigint]): Fraction =>
  new Fraction(numerator, denominator);
const fractionText = (value: Fraction): string => `${value.s * value.n}/${value.d}`;
const ratioText = (value: { numerator: bigint; denominator: bigint }): string =>
  `${value.numerator}/${value.denominator}`;

// ---- Regression, linear algebra, complex numbers and polynomials ----

type Series = { x: number[]; y: number[] };

/** Two data sets of 1,000 points: x uniform in [0.5, 10), y = `curve(x, standard normal noise)`. Seeded, so identical for every library. */
function series(seed: number, curve: (x: number, noise: number) => number): Series[] {
  return [seed * 100, seed * 100 + 1].map(state => {
    const random = createRandom(state);
    const x = Array.from({ length: 1000 }, () => random.float(0.5, 10));
    return { x, y: x.map(value => curve(value, random.gaussian())) };
  });
}

const points = (x: readonly number[], y: readonly number[]): [number, number][] =>
  x.map((value, index): [number, number] => [value, y[index] ?? 0]);

// regression-js rounds its output to 2 decimals unless told otherwise.
const REGRESSION_OPTIONS = { precision: 15 } as const;

type MatrixPair = { a: number[][]; b: number[][] };

/** Three seeded pairs of n×n matrices with entries in [-1, 1); `a` also gets +n on its diagonal, which keeps it well-conditioned for solve, determinant and inverse. */
function matrixPairs(n: number): MatrixPair[] {
  return [11, 22, 33].map(seed => {
    const random = createRandom(seed + n);
    const fill = (): number[][] =>
      Array.from({ length: n }, () => Array.from({ length: n }, () => random.float(-1, 1)));
    const a = fill().map((row, index) => row.map((value, column) => (index === column ? value + n : value)));
    return { a, b: fill() };
  });
}

/** Numbers to 9 significant digits, comma-separated. */
const list = (values: readonly number[]): string => values.map(value => sig9(value)).join(',');

/** Every number inside nested arrays, in row order. */
function flatNumbers(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (Array.isArray(value)) return value.flatMap(item => flatNumbers(item));
  throw new TypeError('expected numbers or arrays of numbers');
}

const matrixText = (matrix: readonly (readonly number[])[]): string => matrix.map(row => list(row)).join(';');

type Square = { a: number[][] };

/** The three diagonally dominant 20×20 matrices of `matrixPairs(20)`, for the general eigen group. */
const generalSquares: Square[] = matrixPairs(20).map(({ a }) => ({ a }));

/** Their symmetric parts (A + Aᵀ)/2, exactly symmetric, for the symmetric eigen group. */
const symmetricSquares: Square[] = generalSquares.map(({ a }) => ({
  a: a.map((row, i) => row.map((value, j) => (value + (a[j]?.[i] ?? 0)) / 2)),
}));

/** Real eigenvalues sorted ascending, each to 9 significant digits. */
const sortedText = (values: readonly number[]): string => list(values.toSorted((p, q) => p - q));

/** The diagonally dominant 50×50 matrices of `matrixPairs(50)`, for QR. */
const qrSquares: Square[] = matrixPairs(50).map(({ a }) => ({ a }));

/** Their symmetric parts: diagonally dominant with a positive diagonal, so symmetric positive definite. */
const spdSquares: Square[] = qrSquares.map(({ a }) => ({
  a: a.map((row, i) => row.map((value, j) => (value + (a[j]?.[i] ?? 0)) / 2)),
}));

/** Three seeded 30×30 matrices with entries in [-1, 1) and no diagonal boost, for the SVD. */
const svdSquares: Square[] = matrixPairs(30).map(({ b }) => ({ a: b }));

type LeastSquaresProblem = { a: number[][]; b: number[] };

/** Three seeded overdetermined systems: A is 100×10 with entries in [-1, 1), b has 100 entries. */
const leastSquaresProblems: LeastSquaresProblem[] = [44, 55, 66].map(seed => {
  const random = createRandom(seed);
  const a = Array.from({ length: 100 }, () => Array.from({ length: 10 }, () => random.float(-1, 1)));
  return { a, b: Array.from({ length: 100 }, () => random.float(-1, 1)) };
});

/** |entries| of R, row by row, to 9 significant digits: R is unique up to the sign of each row. */
const absoluteText = (values: readonly number[]): string => list(values.map(value => Math.abs(value)));

type ComplexPair = { a: readonly [number, number]; b: readonly [number, number] };

const complexPairs: readonly ComplexPair[] = [
  { a: [3, 4], b: [1, -2] },
  { a: [-2.5, 0.5], b: [0.75, 3] },
  { a: [0.1, -7], b: [2, 0.001] },
  { a: [5, 0], b: [0, 1] },
  { a: [-4, 0], b: [1.5, -0.5] },
  { a: [1000, -2000], b: [3, 4] },
];

/** Real and imaginary part of a complex number from any of the three libraries, to 9 significant digits. */
function parts(value: unknown): string {
  if (typeof value === 'object' && value !== null && 're' in value && 'im' in value) {
    const { re, im } = value;
    if (typeof re === 'number' && typeof im === 'number') return `${sig9(re)},${sig9(im)}`;
  }
  throw new TypeError('not a complex number');
}

/** Roots sorted by real part, then imaginary part, each to 9 significant digits. */
const rootsText = (roots: readonly { re: number; im: number }[]): string =>
  roots
    .map(({ re, im }) => ({ re: sig9(re), im: sig9(im) }))
    .toSorted((p, q) => Number(p.re) - Number(q.re) || Number(p.im) - Number(q.im))
    .map(({ re, im }) => `${re},${im}`)
    .join(';');

export default defineSuite({
  id: '@arki/math',
  intro:
    'Speed of `@arki/math` against the libraries most people reach for: decimal.js, big.js and bignumber.js for decimal arithmetic; fraction.js for exact fractions; simple-statistics and jstat for descriptive statistics; jstat for probability distributions; simple-statistics and regression (regression-js) for curve fitting; ml-matrix and mathjs for linear algebra; complex.js and mathjs for complex numbers; mathjs for polynomial roots. Each table only ranks libraries that returned the same result on every checked input. The published tables come from a publish run on an idle machine and keep every case, including the ones where `@arki/math` is slower.',
  notes: [
    '`@arki/math` Decimal is exact: it stores a bigint plus a scale and never rounds unless you ask. Division throws when the result does not terminate, so every divide case passes `{ scale: 10, rounding: "halfEven" }`.',
    'The other decimal libraries are configured to keep the same promise: decimal.js works at 100 significant digits (enough to be exact on every add and multiply input here; its default is 20) with half-even rounding, and big.js and bignumber.js round each division once, at 10 places, half-even.',
    '`@arki/math` Decimal keeps the scale it was given (`1.50` stays `1.50`); the other libraries drop trailing zeros. Results are compared after dropping trailing zeros.',
    'Rational and fraction.js are exact and reduce to lowest terms; results are compared as `numerator/denominator`.',
    'Statistics run on five data sets of 1,000 numbers (a sine wave, values near 1e9, negatives, a constant, random cents) and are compared to 12 significant digits, because compensated and plain summation can differ in the last bits.',
    'Statistics in `@arki/math` check that every element is a finite number, never modify the input, use compensated summation, and select percentiles with quickselect on a checked copy (falling back to a sort when selection stalls). simple-statistics also uses compensated summation and quickselect on a copy; jstat sorts a full copy.',
    'Regression runs on two seeded data sets of 1,000 points, linear algebra on three seeded sets of matrices (50×50, or 20×20 for inverse; the matrix to solve, invert or take the determinant of is diagonally dominant so every library is well-conditioned), eigendecompositions on three seeded 20×20 matrices (the diagonally dominant ones, and their symmetric parts for the symmetric group; every library also computes eigenvectors, which ml-matrix and mathjs do by default), complex numbers on six pairs that include a real, an imaginary and a negative-real input. All are compared to 9 significant digits, with values below 1e-12 counted as 0. Matrices are converted to ml-matrix `Matrix` objects before timing, as that library expects; mathjs and `@arki/math` take plain `number[][]`.',
    '`@arki/math` linearRegression also computes r², which simple-statistics `linearRegression` does not; regression-js is run with `precision: 15` (its default of 2 decimals would round the result). regression-js exponential fits a different curve, so it is shown without a rank.',
    'Distribution values are compared to 9 significant digits, with values below 1e-12 counted as 0.',
  ],
  groups: [
    compare<Pair>({
      id: 'decimal-plus',
      title: 'Decimal plus',
      contract: { id: 'math-decimal-plus/v1', description: 'the exact sum of two decimal strings, as plain text' },
      inputs: sumPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: decimal(a), y: decimal(b) }),
          run: ({ x, y }) => x.plus(y),
          normalize: result => plain(result.toString()),
        }),
        decimal: c({
          label: 'decimal.js',
          package: 'decimal.js',
          setup: ({ a, b }) => ({ x: new Dec(a), y: new Dec(b) }),
          run: ({ x, y }) => x.plus(y),
          normalize: result => plain(result.toFixed()),
        }),
        big: c({
          label: 'big.js',
          package: 'big.js',
          setup: ({ a, b }) => ({ x: new Big(a), y: new Big(b) }),
          run: ({ x, y }) => x.plus(y),
          normalize: result => plain(result.toFixed()),
        }),
        bignumber: c({
          label: 'bignumber.js',
          package: 'bignumber.js',
          setup: ({ a, b }) => ({ x: new BigNumber(a), y: new BigNumber(b) }),
          run: ({ x, y }) => x.plus(y),
          normalize: result => plain(result.toFixed()),
        }),
      }),
    }),
    compare<Pair>({
      id: 'decimal-times',
      title: 'Decimal times',
      contract: { id: 'math-decimal-times/v1', description: 'the exact product of two decimal strings, as plain text' },
      inputs: productPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: decimal(a), y: decimal(b) }),
          run: ({ x, y }) => x.times(y),
          normalize: result => plain(result.toString()),
        }),
        decimal: c({
          label: 'decimal.js',
          package: 'decimal.js',
          setup: ({ a, b }) => ({ x: new Dec(a), y: new Dec(b) }),
          run: ({ x, y }) => x.times(y),
          normalize: result => plain(result.toFixed()),
        }),
        big: c({
          label: 'big.js',
          package: 'big.js',
          setup: ({ a, b }) => ({ x: new Big(a), y: new Big(b) }),
          run: ({ x, y }) => x.times(y),
          normalize: result => plain(result.toFixed()),
        }),
        bignumber: c({
          label: 'bignumber.js',
          package: 'bignumber.js',
          setup: ({ a, b }) => ({ x: new BigNumber(a), y: new BigNumber(b) }),
          run: ({ x, y }) => x.times(y),
          normalize: result => plain(result.toFixed()),
        }),
      }),
    }),
    compare<Pair>({
      id: 'decimal-divide',
      title: 'Decimal divide, 10 places, half-even',
      contract: {
        id: 'math-decimal-divide-10-half-even/v1',
        description: 'the quotient rounded once to 10 decimal places, half-even (0.00000000025 / 1 → 0.0000000002)',
      },
      inputs: divisionPairs,
      baseline: 'arki',
      note: 'decimal.js rounds to significant digits, not decimal places, so it divides at 100 digits and then rounds to 10 places.',
      cases: c => ({
        arki: c({
          label: '@arki/math dividedBy({ scale, rounding })',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: decimal(a), y: decimal(b) }),
          run: ({ x, y }) => x.dividedBy(y, SCALE_OPTIONS),
          normalize: result => result.toFixed(SCALE),
        }),
        decimal: c({
          label: 'decimal.js div + toDecimalPlaces',
          package: 'decimal.js',
          setup: ({ a, b }) => ({ x: new Dec(a), y: new Dec(b) }),
          run: ({ x, y }) => x.div(y).toDecimalPlaces(SCALE, Decimal.ROUND_HALF_EVEN),
          normalize: result => result.toFixed(SCALE),
        }),
        big: c({
          label: 'big.js div (DP 10, half-even)',
          package: 'big.js',
          setup: ({ a, b }) => ({ x: new Big10(a), y: new Big10(b) }),
          run: ({ x, y }) => x.div(y),
          normalize: result => result.toFixed(SCALE),
        }),
        bignumber: c({
          label: 'bignumber.js dividedBy (10 places, half-even)',
          package: 'bignumber.js',
          setup: ({ a, b }) => ({ x: new BN10(a), y: new BN10(b) }),
          run: ({ x, y }) => x.dividedBy(y),
          normalize: result => result.toFixed(SCALE),
        }),
      }),
    }),
    compare<string>({
      id: 'decimal-parse',
      title: 'Decimal parse a string',
      contract: { id: 'math-decimal-parse/v1', description: 'the value of a plain decimal string' },
      inputs: ['1234.5678', '-0.001', '0', LONG, '007.50', '0.1', '-98765.4321'],
      expected: text => plain(text.replace(/^(-?)0+(?=\d)/u, '$1')),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math decimal()',
          package: '@arki/math',
          run: (text: string) => decimal(text),
          normalize: result => plain(result.toString()),
        }),
        decimal: c({
          label: 'decimal.js',
          package: 'decimal.js',
          run: (text: string) => new Dec(text),
          normalize: result => plain(result.toFixed()),
        }),
        big: c({
          label: 'big.js',
          package: 'big.js',
          run: (text: string) => new Big(text),
          normalize: result => plain(result.toFixed()),
        }),
        bignumber: c({
          label: 'bignumber.js',
          package: 'bignumber.js',
          run: (text: string) => new BigNumber(text),
          normalize: result => plain(result.toFixed()),
        }),
      }),
    }),
    compare<string>({
      id: 'decimal-to-string',
      title: 'Decimal to plain text',
      contract: {
        id: 'math-decimal-plain-text/v1',
        description: 'plain notation, never exponent form, for values with no trailing zeros',
      },
      inputs: [LONG, '0.00000000000000000001', '-12.3', '0', '1000000000000000000000', '-0.000123'],
      expected: text => text,
      baseline: 'arki',
      note: 'The other libraries print large and tiny values in exponent form from `toString()`, so their rows call `toFixed()`.',
      cases: c => ({
        arki: c({
          label: '@arki/math toString',
          package: '@arki/math',
          setup: (text: string) => decimal(text),
          run: value => value.toString(),
        }),
        decimal: c({
          label: 'decimal.js toFixed()',
          package: 'decimal.js',
          setup: (text: string) => new Dec(text),
          run: value => value.toFixed(),
        }),
        big: c({
          label: 'big.js toFixed()',
          package: 'big.js',
          setup: (text: string) => new Big(text),
          run: value => value.toFixed(),
        }),
        bignumber: c({
          label: 'bignumber.js toFixed()',
          package: 'bignumber.js',
          setup: (text: string) => new BigNumber(text),
          run: value => value.toFixed(),
        }),
      }),
    }),
    compare<Fractions>({
      id: 'rational-plus',
      title: 'Rational plus',
      contract: { id: 'math-rational-plus/v1', description: 'the exact sum in lowest terms, as numerator/denominator' },
      inputs: fractionPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math ratio',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: ratio(a[0], a[1]), y: ratio(b[0], b[1]) }),
          run: ({ x, y }) => x.plus(y),
          normalize: ratioText,
        }),
        fraction: c({
          label: 'fraction.js',
          package: 'fraction.js',
          setup: ({ a, b }) => ({ x: fraction(a), y: fraction(b) }),
          run: ({ x, y }) => x.add(y),
          normalize: fractionText,
        }),
      }),
    }),
    compare<Fractions>({
      id: 'rational-times',
      title: 'Rational times',
      contract: {
        id: 'math-rational-times/v1',
        description: 'the exact product in lowest terms, as numerator/denominator',
      },
      inputs: fractionPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math ratio',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: ratio(a[0], a[1]), y: ratio(b[0], b[1]) }),
          run: ({ x, y }) => x.times(y),
          normalize: ratioText,
        }),
        fraction: c({
          label: 'fraction.js',
          package: 'fraction.js',
          setup: ({ a, b }) => ({ x: fraction(a), y: fraction(b) }),
          run: ({ x, y }) => x.mul(y),
          normalize: fractionText,
        }),
      }),
    }),
    compare<readonly number[]>({
      id: 'mean',
      title: 'Mean of 1,000 numbers',
      contract: { id: 'math-mean-1000/v1', description: 'the arithmetic mean, to 12 significant digits' },
      inputs: datasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math mean',
          package: '@arki/math',
          run: (xs: readonly number[]) => mean(xs),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics mean',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.mean(xs),
          normalize: sig12,
        }),
        jstat: c({
          label: 'jstat mean',
          package: 'jstat',
          run: (xs: readonly number[]) => jStat.mean(xs),
          normalize: sig12,
        }),
      }),
    }),
    compare<readonly number[]>({
      id: 'stddev',
      title: 'Population standard deviation of 1,000 numbers',
      contract: {
        id: 'math-stddev-population-1000/v1',
        description: 'the population standard deviation (divide by n), to 12 significant digits',
      },
      inputs: datasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math stddev({ ddof: 0 })',
          package: '@arki/math',
          run: (xs: readonly number[]) => stddev(xs, { ddof: 0 }),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics standardDeviation',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.standardDeviation(xs),
          normalize: sig12,
        }),
        jstat: c({
          label: 'jstat stdev',
          package: 'jstat',
          run: (xs: readonly number[]) => jStat.stdev(xs),
          normalize: sig12,
        }),
      }),
    }),
    compare<readonly number[]>({
      id: 'percentile',
      title: '90th percentile of 1,000 numbers',
      contract: {
        id: 'math-percentile-90-r7-1000/v1',
        description:
          'the 90th percentile by linear interpolation between closest ranks (R-7), to 12 significant digits',
      },
      inputs: datasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math percentile',
          package: '@arki/math',
          run: (xs: readonly number[]) => percentile(xs, 90),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics quantile',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.quantile(xs, 0.9),
          normalize: sig12,
        }),
        jstat: c({
          label: 'jstat percentile',
          package: 'jstat',
          run: (xs: readonly number[]) => jStat.percentile(xs, 0.9),
          normalize: sig12,
        }),
      }),
    }),
    compare<number>({
      id: 'normal-cdf',
      title: 'Standard normal cdf',
      contract: { id: 'math-normal-cdf/v1', description: 'P(Z ≤ x) for the standard normal, to 9 significant digits' },
      inputs: [-5, -1.96, 0, 0.5, 1.96, 3, 8],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math normal().cdf',
          package: '@arki/math',
          setup: (x: number) => ({ distribution: normal(), x }),
          run: ({ distribution, x }) => distribution.cdf(x),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat normal.cdf',
          package: 'jstat',
          run: (x: number) => jStat.normal.cdf(x, 0, 1),
          normalize: sig9,
        }),
      }),
    }),
    compare<number>({
      id: 'normal-quantile',
      title: 'Standard normal quantile',
      contract: {
        id: 'math-normal-quantile/v1',
        description: 'the x with P(Z ≤ x) = p for the standard normal, to 9 significant digits',
      },
      inputs: [1e-10, 0.001, 0.025, 0.5, 0.975, 0.999],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math normal().quantile',
          package: '@arki/math',
          setup: (p: number) => ({ distribution: normal(), p }),
          run: ({ distribution, p }) => distribution.quantile(p),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat normal.inv',
          package: 'jstat',
          run: (p: number) => jStat.normal.inv(p, 0, 1),
          normalize: sig9,
        }),
      }),
    }),
    scenario<{ p: number; df: number }>({
      id: 'student-t-quantile',
      title: 'Student t quantile',
      inputs: [
        { p: 0.975, df: 10 },
        { p: 0.95, df: 1 },
        { p: 0.5, df: 5 },
        { p: 0.01, df: 3 },
        { p: 0.999, df: 30 },
        { p: 0.9, df: 2.5 },
      ],
      note: 'Not ranked: the two rows keep different accuracy. `@arki/math` solves the quantile until |cdf(x) − p| ≤ 1e-12 and rejects bad input; jstat `studentt.inv` is accurate to about 8 significant digits (df 10, p 0.975: 2.22813884 against the true 2.22813885).',
      cases: c => ({
        arki: c({
          label: '@arki/math studentT(df).quantile',
          package: '@arki/math',
          setup: ({ p, df }) => ({ distribution: studentT(df), p }),
          run: ({ distribution, p }) => distribution.quantile(p),
        }),
        jstat: c({
          label: 'jstat studentt.inv',
          package: 'jstat',
          run: ({ p, df }: { p: number; df: number }) => jStat.studentt.inv(p, df),
        }),
      }),
    }),
    // ---- Gamma, beta, log-normal, Weibull, hypergeometric and negative binomial ----
    // Each timed call builds the distribution and evaluates it, as jstat does in every call,
    // so the per-distribution setup (ln Γ, ln B) is inside the measurement on both rows.
    compare<{ x: number; shape: number; scale: number }>({
      id: 'gamma-cdf',
      title: 'Gamma distribution cdf',
      contract: { id: 'math-gamma-cdf/v1', description: 'P(X ≤ x) for Gamma(shape, scale), to 9 significant digits' },
      inputs: [
        { x: 10.000_011_31, shape: 9, scale: 2 },
        { x: 0.5, shape: 0.5, scale: 1 },
        { x: 150, shape: 100, scale: 1 },
        { x: 0.001, shape: 2, scale: 3 },
        { x: 40, shape: 9, scale: 2 },
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math gammaDistribution().cdf',
          package: '@arki/math',
          run: ({ x, shape, scale }) => gammaDistribution(shape, scale).cdf(x),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat gamma.cdf',
          package: 'jstat',
          run: ({ x, shape, scale }: { x: number; shape: number; scale: number }) => jStat.gamma.cdf(x, shape, scale),
          normalize: sig9,
        }),
      }),
    }),
    compare<{ p: number; shape: number; scale: number }>({
      id: 'gamma-quantile',
      title: 'Gamma distribution quantile',
      contract: {
        id: 'math-gamma-quantile/v1',
        description: 'the x with P(X ≤ x) = p for Gamma(shape, scale), to 9 significant digits',
      },
      inputs: [
        { p: 0.068_094, shape: 9, scale: 2 },
        { p: 0.001, shape: 9, scale: 2 },
        { p: 0.5, shape: 0.5, scale: 1 },
        { p: 0.999, shape: 100, scale: 1 },
        { p: 0.25, shape: 2, scale: 3 },
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math gammaDistribution().quantile',
          package: '@arki/math',
          run: ({ p, shape, scale }) => gammaDistribution(shape, scale).quantile(p),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat gamma.inv',
          package: 'jstat',
          run: ({ p, shape, scale }: { p: number; shape: number; scale: number }) => jStat.gamma.inv(p, shape, scale),
          normalize: sig9,
        }),
      }),
    }),
    scenario<{ x: number; a: number; b: number }>({
      id: 'beta-cdf',
      title: 'Beta distribution cdf',
      inputs: [
        { x: 0.5, a: 8, b: 10 },
        { x: 0.1, a: 8, b: 10 },
        { x: 0.3, a: 0.5, b: 0.5 },
        { x: 0.9, a: 2, b: 5 },
        { x: 0.45, a: 50, b: 60 },
      ],
      note: 'Not ranked: the two rows keep different accuracy. `@arki/math` is checked against mpmath to 1e-13 relative; jstat `beta.cdf` keeps about 8 significant digits (a = b = 0.5 at x = 0.3: 0.369010117 against the true 0.369010120).',
      cases: c => ({
        arki: c({
          label: '@arki/math betaDistribution().cdf',
          package: '@arki/math',
          run: ({ x, a, b }) => betaDistribution(a, b).cdf(x),
        }),
        jstat: c({
          label: 'jstat beta.cdf',
          package: 'jstat',
          run: ({ x, a, b }: { x: number; a: number; b: number }) => jStat.beta.cdf(x, a, b),
        }),
      }),
    }),
    scenario<{ p: number; a: number; b: number }>({
      id: 'beta-quantile',
      title: 'Beta distribution quantile',
      inputs: [
        { p: 0.685_470_581, a: 8, b: 10 },
        { p: 0.01, a: 8, b: 10 },
        { p: 0.5, a: 2, b: 5 },
        { p: 0.99, a: 2, b: 5 },
        { p: 0.3, a: 50, b: 60 },
      ],
      note: 'Not ranked: the two rows keep different accuracy. `@arki/math` solves the quantile until |cdf(x) − p| ≤ 1e-12; jstat `beta.inv` keeps about 8 significant digits (a = 50, b = 60, p = 0.3: 0.429409731 against the true 0.429409732).',
      cases: c => ({
        arki: c({
          label: '@arki/math betaDistribution().quantile',
          package: '@arki/math',
          run: ({ p, a, b }) => betaDistribution(a, b).quantile(p),
        }),
        jstat: c({
          label: 'jstat beta.inv',
          package: 'jstat',
          run: ({ p, a, b }: { p: number; a: number; b: number }) => jStat.beta.inv(p, a, b),
        }),
      }),
    }),
    compare<{ x: number; mu: number; sigma: number }>({
      id: 'lognormal-cdf',
      title: 'Log-normal distribution cdf',
      contract: {
        id: 'math-lognormal-cdf/v1',
        description: 'P(X ≤ x) where ln X ~ N(mu, sigma²), to 9 significant digits',
      },
      inputs: [
        { x: 4, mu: 3.5, sigma: 1.2 },
        { x: 1, mu: 0, sigma: 1 },
        { x: 100, mu: 3.5, sigma: 1.2 },
        { x: 0.05, mu: -2, sigma: 0.25 },
        { x: 30, mu: 1, sigma: 3 },
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math lognormal().cdf',
          package: '@arki/math',
          run: ({ x, mu, sigma }) => lognormal(mu, sigma).cdf(x),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat lognormal.cdf',
          package: 'jstat',
          run: ({ x, mu, sigma }: { x: number; mu: number; sigma: number }) => jStat.lognormal.cdf(x, mu, sigma),
          normalize: sig9,
        }),
      }),
    }),
    compare<{ x: number; shape: number; scale: number }>({
      id: 'weibull-cdf',
      title: 'Weibull distribution cdf',
      contract: {
        id: 'math-weibull-cdf/v1',
        description: 'P(X ≤ x) for Weibull(shape, scale), to 9 significant digits',
      },
      inputs: [
        { x: 105, shape: 20, scale: 100 },
        { x: 1, shape: 0.5, scale: 1 },
        { x: 3, shape: 1.5, scale: 2 },
        { x: 0.004, shape: 3.4, scale: 0.01 },
        { x: 90, shape: 20, scale: 100 },
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math weibull().cdf',
          package: '@arki/math',
          run: ({ x, shape, scale }) => weibull(shape, scale).cdf(x),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat weibull.cdf',
          package: 'jstat',
          // jstat takes the scale first.
          run: ({ x, shape, scale }: { x: number; shape: number; scale: number }) => jStat.weibull.cdf(x, scale, shape),
          normalize: sig9,
        }),
      }),
    }),
    compare<{ k: number; population: number; successes: number; draws: number }>({
      id: 'hypergeometric-cdf',
      title: 'Hypergeometric distribution cdf',
      contract: {
        id: 'math-hypergeometric-cdf/v1',
        description: 'P(X ≤ k) marked items among draws without replacement, to 9 significant digits',
      },
      inputs: [
        { k: 1, population: 20, successes: 8, draws: 4 },
        { k: 5, population: 50, successes: 10, draws: 20 },
        { k: 30, population: 1000, successes: 300, draws: 100 },
        { k: 25, population: 1000, successes: 300, draws: 100 },
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math hypergeometric().cdf',
          package: '@arki/math',
          run: ({ k, population, successes, draws }) => hypergeometric(population, successes, draws).cdf(k),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat hypgeom.cdf',
          package: 'jstat',
          run: ({
            k,
            population,
            successes,
            draws,
          }: {
            k: number;
            population: number;
            successes: number;
            draws: number;
          }) => jStat.hypgeom.cdf(k, population, successes, draws),
          normalize: sig9,
        }),
      }),
    }),
    compare<{ k: number; successes: number; p: number }>({
      id: 'negative-binomial-cdf',
      title: 'Negative binomial distribution cdf',
      contract: {
        id: 'math-negative-binomial-cdf/v1',
        description: 'P(at most k failures before the r-th success), to 9 significant digits',
      },
      inputs: [
        { k: 10, successes: 5, p: 0.25 },
        { k: 0, successes: 1, p: 0.5 },
        { k: 30, successes: 5, p: 0.25 },
        { k: 200, successes: 20, p: 0.1 },
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math negativeBinomial().cdf',
          package: '@arki/math',
          run: ({ k, successes, p }) => negativeBinomial(successes, p).cdf(k),
          normalize: sig9,
        }),
        jstat: c({
          label: 'jstat negbin.cdf',
          package: 'jstat',
          run: ({ k, successes, p }: { k: number; successes: number; p: number }) => jStat.negbin.cdf(k, successes, p),
          normalize: sig9,
        }),
      }),
    }),
    // ---- Shape statistics and the geometric and harmonic means (1,000 numbers) ----
    // The constant data set is left out: skewness and kurtosis are undefined without spread.
    compare<readonly number[]>({
      id: 'skewness',
      title: 'Sample skewness of 1,000 numbers',
      contract: {
        id: 'math-skewness-sample-1000/v1',
        description: 'the adjusted Fisher–Pearson sample skewness (Excel SKEW), to 12 significant digits',
      },
      inputs: spreadDatasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math skewness',
          package: '@arki/math',
          run: (xs: readonly number[]) => skewness(xs),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics sampleSkewness',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.sampleSkewness(xs),
          normalize: sig12,
        }),
      }),
    }),
    scenario<readonly number[]>({
      id: 'skewness-population',
      title: 'Population skewness of 1,000 numbers',
      inputs: spreadDatasets,
      note: 'Not ranked: the two rows keep different accuracy. On data far from 0 (1e9 plus noise of width 1e6) jstat `skewness` loses digits to the rounding of the mean: −0.00283178022050 against the exact −0.00283178021288; `@arki/math` corrects for it and gives −0.00283178021288.',
      cases: c => ({
        arki: c({
          label: '@arki/math skewness({ ddof: 0 })',
          package: '@arki/math',
          run: (xs: readonly number[]) => skewness(xs, { ddof: 0 }),
        }),
        jstat: c({ label: 'jstat skewness', package: 'jstat', run: (xs: readonly number[]) => jStat.skewness(xs) }),
      }),
    }),
    compare<readonly number[]>({
      id: 'kurtosis',
      title: 'Sample excess kurtosis of 1,000 numbers',
      contract: {
        id: 'math-kurtosis-sample-1000/v1',
        description: 'the sample excess kurtosis (Excel KURT), to 12 significant digits',
      },
      inputs: spreadDatasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math kurtosis',
          package: '@arki/math',
          run: (xs: readonly number[]) => kurtosis(xs),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics sampleKurtosis',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.sampleKurtosis(xs),
          normalize: sig12,
        }),
      }),
    }),
    compare<readonly number[]>({
      id: 'geometric-mean',
      title: 'Geometric mean of 1,000 positive numbers',
      contract: {
        id: 'math-geometric-mean-1000/v1',
        description: 'the n-th root of the product of n positive numbers (Excel GEOMEAN), to 12 significant digits',
      },
      inputs: positiveDatasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math geometricMean',
          package: '@arki/math',
          run: (xs: readonly number[]) => geometricMean(xs),
          normalize: sig12,
        }),
        jstat: c({
          label: 'jstat geomean',
          package: 'jstat',
          run: (xs: readonly number[]) => jStat.geomean(xs),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics geometricMean',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.geometricMean(xs),
          differs: 'multiplies the raw product, which overflows to Infinity on these data sets',
        }),
      }),
    }),
    compare<readonly number[]>({
      id: 'harmonic-mean',
      title: 'Harmonic mean of 1,000 positive numbers',
      contract: {
        id: 'math-harmonic-mean-1000/v1',
        description: 'n divided by the sum of reciprocals (Excel HARMEAN), to 12 significant digits',
      },
      inputs: positiveDatasets,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math harmonicMean',
          package: '@arki/math',
          run: (xs: readonly number[]) => harmonicMean(xs),
          normalize: sig12,
        }),
        ss: c({
          label: 'simple-statistics harmonicMean',
          package: 'simple-statistics',
          setup: (xs: readonly number[]) => [...xs],
          run: xs => ss.harmonicMean(xs),
          normalize: sig12,
        }),
      }),
    }),
    scenario<{ n: number; x: number }>({
      id: 'bessel',
      title: 'Bessel functions J, Y, I, K',
      inputs: [
        { n: 0, x: 1.9 },
        { n: 2, x: 1.9 },
        { n: 5, x: 12.5 },
        { n: 1, x: 40 },
        { n: 30, x: 8 },
      ],
      note: 'Not ranked: none of the compared libraries (jstat, simple-statistics, mathjs) has Bessel functions.',
      cases: c => ({
        j: c({ label: '@arki/math besselJ', package: '@arki/math', run: ({ n, x }) => besselJ(n, x) }),
        y: c({ label: '@arki/math besselY', package: '@arki/math', run: ({ n, x }) => besselY(n, x) }),
        i: c({ label: '@arki/math besselI', package: '@arki/math', run: ({ n, x }) => besselI(n, x) }),
        k: c({ label: '@arki/math besselK', package: '@arki/math', run: ({ n, x }) => besselK(n, x) }),
      }),
    }),
    compare<Series>({
      id: 'linear-regression',
      title: 'Linear regression (1,000 points)',
      contract: {
        id: 'math-linear-regression/v1',
        description: 'least-squares slope and intercept of y on x, to 9 significant digits',
      },
      inputs: series(1, (x, noise) => 5 + 3 * x + noise * 2),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math linearRegression',
          package: '@arki/math',
          run: ({ x, y }: Series) => linearRegression(x, y),
          normalize: fit => list([fit.slope, fit.intercept]),
        }),
        ss: c({
          label: 'simple-statistics linearRegression',
          package: 'simple-statistics',
          setup: ({ x, y }: Series) => points(x, y),
          run: data => ss.linearRegression(data),
          normalize: fit => list([fit.m, fit.b]),
        }),
        regression: c({
          label: 'regression linear',
          package: 'regression',
          setup: ({ x, y }: Series) => points(x, y),
          run: data => regression.linear(data, REGRESSION_OPTIONS),
          normalize: fit => list(fit.equation),
        }),
      }),
    }),
    compare<Series>({
      id: 'power-regression',
      title: 'Power regression (1,000 points)',
      contract: {
        id: 'math-power-regression/v1',
        description: 'y = a·x^b fitted by least squares on ln y against ln x; a and b to 9 significant digits',
      },
      inputs: series(2, (x, noise) => 2 * x ** 1.5 * (1 + noise * 0.05)),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math powerRegression',
          package: '@arki/math',
          run: ({ x, y }: Series) => powerRegression(x, y),
          normalize: fit => list([fit.a, fit.b]),
        }),
        regression: c({
          label: 'regression power',
          package: 'regression',
          setup: ({ x, y }: Series) => points(x, y),
          run: data => regression.power(data, REGRESSION_OPTIONS),
          normalize: fit => list(fit.equation),
        }),
      }),
    }),
    scenario<Series>({
      id: 'exponential-regression',
      title: 'Exponential regression (1,000 points)',
      inputs: series(3, (x, noise) => 1.5 * Math.exp(0.25 * x) * (1 + noise * 0.05)),
      note: 'Not ranked: the rows fit different curves. `@arki/math` fits ln y against x by least squares (the standard log-linear fit). regression-js minimizes a y-weighted error instead, so its a and b differ in the 3rd digit on noisy data.',
      cases: c => ({
        arki: c({
          label: '@arki/math exponentialRegression',
          package: '@arki/math',
          run: ({ x, y }: Series) => exponentialRegression(x, y),
        }),
        regression: c({
          label: 'regression exponential',
          package: 'regression',
          setup: ({ x, y }: Series) => points(x, y),
          run: data => regression.exponential(data, REGRESSION_OPTIONS),
        }),
      }),
    }),
    compare<Series>({
      id: 'polynomial-regression',
      title: 'Polynomial regression, degree 2 (1,000 points)',
      contract: {
        id: 'math-polynomial-regression/v1',
        description: 'least-squares quadratic y = c0 + c1·x + c2·x²; the three coefficients to 9 significant digits',
      },
      inputs: series(4, (x, noise) => 1 + 2 * x - 0.3 * x * x + noise),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math polynomialRegression',
          package: '@arki/math',
          run: ({ x, y }: Series) => polynomialRegression(x, y, 2),
          normalize: fit => list(fit.coefficients),
        }),
        regression: c({
          label: 'regression polynomial',
          package: 'regression',
          setup: ({ x, y }: Series) => points(x, y),
          run: data => regression.polynomial(data, { ...REGRESSION_OPTIONS, order: 2 }),
          // regression-js lists the highest power first.
          normalize: fit => list(fit.equation.toReversed()),
        }),
      }),
    }),
    compare<MatrixPair>({
      id: 'matrix-multiply',
      title: 'Matrix multiply (50×50)',
      contract: { id: 'math-matrix-multiply/v1', description: 'the product A·B, every entry to 9 significant digits' },
      inputs: matrixPairs(50),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math multiply',
          package: '@arki/math',
          run: ({ a, b }: MatrixPair) => multiply(a, b),
          normalize: matrixText,
        }),
        mlMatrix: c({
          label: 'ml-matrix mmul',
          package: 'ml-matrix',
          setup: ({ a, b }) => ({ x: new Matrix(a), y: new Matrix(b) }),
          run: ({ x, y }) => x.mmul(y),
          normalize: result => matrixText(result.to2DArray()),
        }),
        mathjs: c({
          label: 'mathjs multiply',
          package: 'mathjs',
          run: ({ a, b }: MatrixPair) => mathMultiply(a, b),
          normalize: matrixText,
        }),
      }),
    }),
    compare<MatrixPair>({
      id: 'matrix-solve',
      title: 'Solve A·x = b (50×50)',
      contract: {
        id: 'math-matrix-solve/v1',
        description: 'the vector x with A·x = b for a well-conditioned square A, every entry to 9 significant digits',
      },
      inputs: matrixPairs(50),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math solve',
          package: '@arki/math',
          setup: ({ a, b }) => ({ a, v: b.map(row => row[0] ?? 0) }),
          run: ({ a, v }) => solve(a, v),
          normalize: result => list(result),
        }),
        mlMatrix: c({
          label: 'ml-matrix solve',
          package: 'ml-matrix',
          setup: ({ a, b }) => ({ x: new Matrix(a), v: Matrix.columnVector(b.map(row => row[0] ?? 0)) }),
          run: ({ x, v }) => mlSolve(x, v),
          normalize: result => list(result.to1DArray()),
        }),
        mathjs: c({
          label: 'mathjs lusolve',
          package: 'mathjs',
          setup: ({ a, b }) => ({ a, v: b.map(row => row[0] ?? 0) }),
          run: ({ a, v }) => lusolve(a, v),
          normalize: result => list(flatNumbers(result.valueOf())),
        }),
      }),
    }),
    compare<MatrixPair>({
      id: 'matrix-determinant',
      title: 'Determinant (50×50)',
      contract: {
        id: 'math-matrix-determinant/v1',
        description: 'det(A) of a well-conditioned square matrix, to 9 significant digits',
      },
      inputs: matrixPairs(50),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math determinant',
          package: '@arki/math',
          run: ({ a }: MatrixPair) => determinant(a),
          normalize: sig9,
        }),
        mlMatrix: c({
          label: 'ml-matrix determinant',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => mlDeterminant(x),
          normalize: sig9,
        }),
        mathjs: c({
          label: 'mathjs det',
          package: 'mathjs',
          run: ({ a }: MatrixPair) => det(a),
          normalize: sig9,
        }),
      }),
    }),
    compare<MatrixPair>({
      id: 'matrix-inverse',
      title: 'Inverse (20×20)',
      contract: {
        id: 'math-matrix-inverse/v1',
        description: 'A⁻¹ of a well-conditioned square matrix, every entry to 9 significant digits',
      },
      inputs: matrixPairs(20),
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math inverse',
          package: '@arki/math',
          run: ({ a }: MatrixPair) => inverse(a),
          normalize: matrixText,
        }),
        mlMatrix: c({
          label: 'ml-matrix inverse',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => mlInverse(x),
          normalize: result => matrixText(result.to2DArray()),
        }),
        mathjs: c({
          label: 'mathjs inv',
          package: 'mathjs',
          run: ({ a }: MatrixPair) => inv(a),
          normalize: matrixText,
        }),
      }),
    }),
    compare<Square>({
      id: 'symmetric-eigen',
      title: 'Symmetric eigendecomposition (20×20)',
      contract: {
        id: 'math-symmetric-eigen/v1',
        description:
          'eigenvalues and eigenvectors of a symmetric matrix; the eigenvalues, sorted, are compared to 9 significant digits',
      },
      inputs: symmetricSquares,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math symmetricEigenDecompose',
          package: '@arki/math',
          run: ({ a }: Square) => symmetricEigenDecompose(a),
          normalize: result => sortedText(result.values),
        }),
        mlMatrix: c({
          label: 'ml-matrix EigenvalueDecomposition',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => new EigenvalueDecomposition(x, { assumeSymmetric: true }),
          normalize: result => sortedText(result.realEigenvalues),
        }),
        mathjs: c({
          label: 'mathjs eigs',
          package: 'mathjs',
          run: ({ a }: Square) => eigs(a),
          normalize: result => sortedText(flatNumbers(result.values.valueOf())),
        }),
      }),
    }),
    compare<Square>({
      id: 'general-eigen',
      title: 'General eigendecomposition (20×20)',
      contract: {
        id: 'math-general-eigen/v1',
        description:
          'eigenvalues (real or complex) and eigenvectors of a non-symmetric real matrix; the eigenvalues, sorted by real then imaginary part, are compared to 9 significant digits',
      },
      inputs: generalSquares,
      baseline: 'arki',
      note: 'mathjs `eigs` is not shown: on all three inputs it throws "The eigenvalues failed to converge" (with its default precision of 1e-15, and still on two of the three with `precision: 1e-8`).',
      cases: c => ({
        arki: c({
          label: '@arki/math eigenDecompose',
          package: '@arki/math',
          run: ({ a }: Square) => eigenDecompose(a),
          normalize: result => rootsText(result.values),
        }),
        mlMatrix: c({
          label: 'ml-matrix EigenvalueDecomposition',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => new EigenvalueDecomposition(x),
          normalize: result =>
            rootsText(result.realEigenvalues.map((re, index) => ({ re, im: result.imaginaryEigenvalues[index] ?? 0 }))),
        }),
      }),
    }),
    compare<Square>({
      id: 'qr-decomposition',
      title: 'QR decomposition (50×50)',
      contract: {
        id: 'math-qr/v1',
        description:
          'Householder A = Q·R without column pivoting, Q formed explicitly; |r_ij| compared to 9 significant digits (R is unique up to row signs)',
      },
      inputs: qrSquares,
      baseline: 'arki',
      note: 'Every row forms both Q and R (ml-matrix computes Q lazily, so its row reads both getters). `@arki/math` runs `{ pivoting: false }`, its plain-QR mode, because pivoting reorders the columns of R; its default (pivoted) mode measured within a few percent of this.',
      cases: c => ({
        arki: c({
          label: '@arki/math qrDecompose',
          package: '@arki/math',
          run: ({ a }: Square) => qrDecompose(a, { pivoting: false }),
          normalize: result => absoluteText(result.upper.flat()),
        }),
        mlMatrix: c({
          label: 'ml-matrix QrDecomposition',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => {
            const decomposition = new QrDecomposition(x);
            return { q: decomposition.orthogonalMatrix, r: decomposition.upperTriangularMatrix };
          },
          normalize: result => absoluteText(result.r.to2DArray().flat()),
        }),
        mathjs: c({
          label: 'mathjs qr',
          package: 'mathjs',
          run: ({ a }: Square) => qr(a),
          normalize: result => absoluteText(flatNumbers(result.R.valueOf())),
        }),
      }),
    }),
    compare<Square>({
      id: 'cholesky',
      title: 'Cholesky decomposition (50×50)',
      contract: {
        id: 'math-cholesky/v1',
        description:
          'the lower-triangular L with A = L·Lᵀ for a symmetric positive definite A, every entry to 9 significant digits',
      },
      inputs: spdSquares,
      baseline: 'arki',
      note: 'mathjs has no Cholesky decomposition. Both rows check that A is symmetric before factoring.',
      cases: c => ({
        arki: c({
          label: '@arki/math choleskyDecompose',
          package: '@arki/math',
          run: ({ a }: Square) => choleskyDecompose(a),
          normalize: result => matrixText(result.lower),
        }),
        mlMatrix: c({
          label: 'ml-matrix CholeskyDecomposition',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => new CholeskyDecomposition(x).lowerTriangularMatrix,
          normalize: result => matrixText(result.to2DArray()),
        }),
      }),
    }),
    compare<Square>({
      id: 'svd',
      title: 'Singular value decomposition (30×30)',
      contract: {
        id: 'math-svd/v1',
        description:
          'singular values and both sets of singular vectors of a general square matrix; the singular values, descending, to 9 significant digits',
      },
      inputs: svdSquares,
      baseline: 'arki',
      note: 'mathjs has no SVD. Both rows compute the left and right singular vectors (ml-matrix does by default).',
      cases: c => ({
        arki: c({
          label: '@arki/math singularValueDecompose',
          package: '@arki/math',
          run: ({ a }: Square) => singularValueDecompose(a),
          normalize: result => list(result.values),
        }),
        mlMatrix: c({
          label: 'ml-matrix SingularValueDecomposition',
          package: 'ml-matrix',
          setup: ({ a }) => new Matrix(a),
          run: x => new SingularValueDecomposition(x),
          normalize: result => list(result.diagonal),
        }),
      }),
    }),
    compare<LeastSquaresProblem>({
      id: 'least-squares',
      title: 'Least squares (100×10)',
      contract: {
        id: 'math-least-squares/v1',
        description: 'the x minimizing ‖A·x − b‖₂ for a full-rank 100×10 A, every entry to 9 significant digits',
      },
      inputs: leastSquaresProblems,
      baseline: 'arki',
      note: '`@arki/math` leastSquares and ml-matrix `solve` both use Householder QR (`@arki/math` with column pivoting and a rank check). mathjs has no least-squares solver; its row solves the normal equations AᵀA·x = Aᵀb with `lusolve`, the usual mathjs recipe, which squares the condition number (harmless on these well-conditioned inputs).',
      cases: c => ({
        arki: c({
          label: '@arki/math leastSquares',
          package: '@arki/math',
          run: ({ a, b }: LeastSquaresProblem) => leastSquares(a, b),
          normalize: result => list(result),
        }),
        mlMatrix: c({
          label: 'ml-matrix solve',
          package: 'ml-matrix',
          setup: ({ a, b }) => ({ x: new Matrix(a), v: Matrix.columnVector(b) }),
          run: ({ x, v }) => mlSolve(x, v),
          normalize: result => list(result.to1DArray()),
        }),
        mathjs: c({
          label: 'mathjs lusolve on the normal equations',
          package: 'mathjs',
          run: ({ a, b }: LeastSquaresProblem) => {
            const at = mathTranspose(a);
            return lusolve(mathMultiply(at, a), mathMultiply(at, b));
          },
          normalize: result => list(flatNumbers(result.valueOf())),
        }),
      }),
    }),
    compare<ComplexPair>({
      id: 'complex-times',
      title: 'Complex times',
      contract: {
        id: 'math-complex-times/v1',
        description: 'the product of two complex numbers; real and imaginary part to 9 significant digits',
      },
      inputs: complexPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math Complex.times',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: complex(a[0], a[1]), y: complex(b[0], b[1]) }),
          run: ({ x, y }) => x.times(y),
          normalize: parts,
        }),
        complexJs: c({
          label: 'complex.js mul',
          package: 'complex.js',
          setup: ({ a, b }) => ({ x: new ComplexJs(a[0], a[1]), y: new ComplexJs(b[0], b[1]) }),
          run: ({ x, y }) => x.mul(y),
          normalize: parts,
        }),
        mathjs: c({
          label: 'mathjs multiply',
          package: 'mathjs',
          setup: ({ a, b }) => ({ x: mathComplex(a[0], a[1]), y: mathComplex(b[0], b[1]) }),
          run: ({ x, y }) => mathMultiply(x, y),
          normalize: parts,
        }),
      }),
    }),
    compare<ComplexPair>({
      id: 'complex-divided-by',
      title: 'Complex dividedBy',
      contract: {
        id: 'math-complex-divide/v1',
        description: 'the quotient of two complex numbers; real and imaginary part to 9 significant digits',
      },
      inputs: complexPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math Complex.dividedBy',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: complex(a[0], a[1]), y: complex(b[0], b[1]) }),
          run: ({ x, y }) => x.dividedBy(y),
          normalize: parts,
        }),
        complexJs: c({
          label: 'complex.js div',
          package: 'complex.js',
          setup: ({ a, b }) => ({ x: new ComplexJs(a[0], a[1]), y: new ComplexJs(b[0], b[1]) }),
          run: ({ x, y }) => x.div(y),
          normalize: parts,
        }),
        mathjs: c({
          label: 'mathjs divide',
          package: 'mathjs',
          setup: ({ a, b }) => ({ x: mathComplex(a[0], a[1]), y: mathComplex(b[0], b[1]) }),
          run: ({ x, y }) => mathDivide(x, y),
          normalize: parts,
        }),
      }),
    }),
    compare<ComplexPair>({
      id: 'complex-pow',
      title: 'Complex pow',
      contract: {
        id: 'math-complex-pow/v1',
        description: 'the principal value of z^w for complex z and w; real and imaginary part to 9 significant digits',
      },
      inputs: complexPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math Complex.pow',
          package: '@arki/math',
          setup: ({ a, b }) => ({ x: complex(a[0], a[1]), y: complex(b[0], b[1]) }),
          run: ({ x, y }) => x.pow(y),
          normalize: parts,
        }),
        complexJs: c({
          label: 'complex.js pow',
          package: 'complex.js',
          setup: ({ a, b }) => ({ x: new ComplexJs(a[0], a[1]), y: new ComplexJs(b[0], b[1]) }),
          run: ({ x, y }) => x.pow(y),
          normalize: parts,
        }),
        mathjs: c({
          label: 'mathjs pow',
          package: 'mathjs',
          setup: ({ a, b }) => ({ x: mathComplex(a[0], a[1]), y: mathComplex(b[0], b[1]) }),
          run: ({ x, y }) => mathPow(x, y),
          normalize: parts,
        }),
      }),
    }),
    compare<ComplexPair>({
      id: 'complex-sqrt',
      title: 'Complex sqrt',
      contract: {
        id: 'math-complex-sqrt/v1',
        description: 'the principal square root; real and imaginary part to 9 significant digits',
      },
      inputs: complexPairs,
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math Complex.sqrt',
          package: '@arki/math',
          setup: ({ a }) => complex(a[0], a[1]),
          run: x => x.sqrt(),
          normalize: parts,
        }),
        complexJs: c({
          label: 'complex.js sqrt',
          package: 'complex.js',
          setup: ({ a }) => new ComplexJs(a[0], a[1]),
          run: x => x.sqrt(),
          normalize: parts,
        }),
        mathjs: c({
          label: 'mathjs sqrt',
          package: 'mathjs',
          setup: ({ a }) => mathComplex(a[0], a[1]),
          run: x => mathSqrt(x),
          normalize: parts,
        }),
      }),
    }),
    compare<string>({
      id: 'complex-parse',
      title: 'Complex parse',
      contract: {
        id: 'math-complex-parse/v1',
        description: 'the number a text like "3+4i" stands for; real and imaginary part to 9 significant digits',
      },
      inputs: ['3+4i', '-2.5-0.5i', '7', '2i', '-i', '1.5e3+2e-3i', '0.125 - 8i'],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math complex(text)',
          package: '@arki/math',
          run: (text: string) => complex(text),
          normalize: parts,
        }),
        complexJs: c({
          label: 'complex.js new Complex(text)',
          package: 'complex.js',
          run: (text: string) => new ComplexJs(text),
          normalize: parts,
        }),
        mathjs: c({
          label: 'mathjs complex(text)',
          package: 'mathjs',
          run: (text: string) => mathComplex(text),
          normalize: parts,
        }),
      }),
    }),
    compare<readonly [number, number, number, number]>({
      id: 'cubic-roots',
      title: 'Cubic roots',
      contract: {
        id: 'math-cubic-roots/v1',
        description:
          'all three roots of ax³+bx²+cx+d, as real/imaginary parts sorted by real part then imaginary part, to 9 significant digits',
      },
      inputs: [
        [1, -6, 11, -6],
        [2, -4, -22, 24],
        [1, 0, 0, -8],
        [1, 2, 3, 4],
        [-3, 0.5, 7, 1.25],
      ],
      baseline: 'arki',
      cases: c => ({
        arki: c({
          label: '@arki/math cubicRoots',
          package: '@arki/math',
          run: ([a, b, c0, d]: readonly [number, number, number, number]) => cubicRoots(a, b, c0, d),
          normalize: result =>
            rootsText(
              result.kind === 'real'
                ? result.roots.map(re => ({ re, im: 0 }))
                : [{ re: result.real, im: 0 }, ...result.complex],
            ),
        }),
        mathjs: c({
          label: 'mathjs polynomialRoot',
          package: 'mathjs',
          run: ([a, b, c0, d]: readonly [number, number, number, number]) => polynomialRoot(d, c0, b, a),
          normalize: result => rootsText(result.map(root => (typeof root === 'number' ? { re: root, im: 0 } : root))),
        }),
      }),
    }),
  ],
});
