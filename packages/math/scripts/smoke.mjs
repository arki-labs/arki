// Cross-runtime smoke test. Runs the BUILT package (dist/) under Node, Bun and
// Deno via `bun run test:runtimes`, and is bundled for the browser target.
// It exercises one call per module; the unit tests cover the details.

import * as floatFinance from '../dist/finance-float.js';
import { besselJ } from '../dist/special.js';
import {
  complex,
  confidenceInterval,
  convert,
  convertExact,
  createRandom,
  cubicRoots,
  decimal,
  findRoot,
  formatCurrency,
  formatFileSize,
  formatNumber,
  formatPercent,
  fromBase,
  gamma,
  gammaDistribution,
  gcd,
  integrate,
  isPrime,
  mean,
  normal,
  num,
  parseNumber,
  payment,
  quartiles,
  ratio,
  round,
  roundToSignificant,
  sampleSize,
  skewness,
  solveTriangles,
  spellNumber,
  spellOrdinal,
  splitUnits,
  sqrt,
  stddev,
  toBase,
} from '../dist/index.js';
import { determinant, solve } from '../dist/linear-algebra.js';
import { ro } from '../dist/words/ro.js';

const exactStrings =
  new Intl.NumberFormat('en-US', { useGrouping: false }).format('9007199254740993') === '9007199254740993';
const hasFormatToParts = typeof Intl.NumberFormat.prototype.formatToParts === 'function';
const errorName = fn => {
  try {
    fn();
    return 'accepted';
  } catch (error) {
    return error.name;
  }
};

const checks = [
  ['decimal exact', decimal('0.1').plus('0.2').toString(), '0.3'],
  ['decimal division', decimal(1).dividedBy(3, { scale: 4, rounding: 'halfEven' }).toString(), '0.3333'],
  ['rational', ratio(1, 3).plus(ratio(1, 6)).toString(), '1/2'],
  ['round what you typed', round(1.005, 2), 1.01],
  ['gcd', gcd(12, 18), 6],
  ['mean', mean([1, 2, 3, 4]), 2.5],
  ['stddev', round(stddev([2, 4, 4, 4, 5, 5, 7, 9], { ddof: 0 }), 6), 2],
  // Hermes (React Native) formats number strings through a double: up to 15
  // shown digits still come out exact, more must fail with the typed error.
  [
    'format currency (exact Decimal input)',
    formatCurrency(decimal('1234.5'), 'EUR', { locale: 'de-DE' }),
    '1.234,50\u00A0€',
  ],
  exactStrings
    ? ['format past 2^53', formatNumber('9007199254740993', { useGrouping: false }), '9007199254740993']
    : [
        'format past 2^53 needs exact strings',
        errorName(() => formatNumber('9007199254740993')),
        'UnsupportedFeatureError',
      ],
  ['format percent', formatPercent(0.125), '12.5%'],
  ['format file size', formatFileSize(1536), '1.5 kB'],
  ['file size jedec', formatFileSize(1536, { system: 'jedec' }), '1.5 KB'],
  hasFormatToParts
    ? ['parse de-DE', parseNumber('1.234,56', { locale: 'de-DE' }), 1234.56]
    : [
        'parse needs formatToParts',
        errorName(() => parseNumber('1,5', { locale: 'de-DE' })),
        'UnsupportedFeatureError',
      ],
  ['parse with explicit symbols', parseNumber('1.234,56', { symbols: { decimal: ',', group: '.' } }), 1234.56],
  ['seeded random', createRandom(42).int(1, 6), createRandom(42).int(1, 6)],
  ['fluent', num(127.3).clamp(0, 100).roundTo(5).value(), 100],
  ['distributions', round(normal().quantile(0.975), 6), 1.959964],
  ['gamma distribution (Excel GAMMA.DIST)', round(gammaDistribution(9, 2).cdf(10.000_011_31), 6), 0.068_094],
  ['special: Bessel J', round(besselJ(2, 1.9), 9), 0.329_925_728],
  ['sample skewness (Excel SKEW)', round(skewness([3, 4, 5, 2, 3, 4, 5, 6, 4, 7]), 6), 0.359_543],
  ['decimal-math', sqrt(2, { scale: 10 }).toString(), '1.4142135624'],
  ['words', spellOrdinal(21), 'twenty-first'],
  ['words locale subpath', spellNumber(21_000, { locale: ro }), 'douăzeci și una de mii'],
  ['units', convert(100, 'C', 'F'), 212],
  ['finance', payment(200_000, 0.005, 360, { scale: 2, rounding: 'halfEven' }).toString(), '1199.10'],
  ['integer', isPrime(9_007_199_254_740_881), true],
  ['number bases past 2^53', fromBase(toBase(2n ** 100n, 36), 36) === 2n ** 100n, true],
  ['significant figures', roundToSignificant(123_456, 2), 120_000],
  ['fuel economy reciprocal', round(convert(30, 'mpg', 'l/100km'), 2), 7.84],
  ['stats inference', sampleSize({ marginOfError: 0.03 }), 1068],
  ['confidence interval', round(confidenceInterval([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).lower, 6), 3.334149],
  ['geometry SSA', solveTriangles({ a: 7, b: 10, A: 30 }, { angleUnit: 'deg' }).length, 2],
  [
    'linear-algebra solve',
    solve(
      [
        [2, 1, 1],
        [4, -6, 0],
        [-2, 7, 2],
      ],
      [5, -2, 9],
    )
      .map(v => round(v, 9))
      .join(),
    '1,1,2',
  ],
  [
    'determinant',
    round(
      determinant([
        [2, 1, 1],
        [4, -6, 0],
        [-2, 7, 2],
      ]),
      9,
    ),
    -16,
  ],
  ['complex', complex(1, 1).pow(2).toString(), '2i'],
  ['polynomial', cubicRoots(1, -6, 11, -6).roots.join(), '1,2,3'],
  ['float finance fractional periods', round(floatFinance.futureValue(1000, 0.05, 7.5), 6), 1441.848875],
  ['NPER with payment', round(floatFinance.periodsToReach(5000, 0, 0.18 / 12, { payment: -200 }), 6), 31.567994],
  ['gamma', round(gamma(0.5) ** 2, 12), round(Math.PI, 12)],
  ['tukey hinges', Object.values(quartiles([1, 2, 3, 4, 5, 6, 7, 8], { method: 'tukey' })).join(), '2.5,4.5,6.5'],
  ['light-year exact', convertExact(1, 'ly', 'm').toString(), '9460730472580800'],
  ['round fast path agrees', round(2.675, 2), 2.68],
  ['round past 2^53', round(1e20, 2), 1e20],
  [
    'composite units',
    splitUnits(90, 'min', ['h', 'min'])
      .map(part => part.value)
      .join(),
    '1,30',
  ],
  ['brent root (Wallis cubic)', round(findRoot(x => x ** 3 - 2 * x - 5, [2, 3]).root, 9), 2.094551482],
  ['adaptive integral', round(integrate(Math.sin, [0, Math.PI]).value, 12), 2],
  [
    'tanh-sinh endpoint singularity',
    round(integrate(x => 1 / Math.sqrt(x), [0, 1], { method: 'tanhSinh' }).value, 9),
    2,
  ],
];

const runtime =
  typeof HermesInternal !== 'undefined'
    ? 'hermes'
    : typeof Deno !== 'undefined'
      ? `deno ${Deno.version.deno}`
      : typeof Bun !== 'undefined'
        ? `bun ${Bun.version}`
        : typeof navigator !== 'undefined' && navigator.userAgent && !navigator.userAgent.includes('Node')
          ? `browser ${navigator.userAgent}`
          : `node ${globalThis.process?.version ?? ''}`;

let failed = 0;
for (const [name, actual, expected] of checks) {
  if (actual !== expected) {
    failed++;
    console.error(`FAIL ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const summary = `${runtime}: ${checks.length - failed}/${checks.length} smoke checks passed`;
if (failed > 0) {
  console.error(summary);
  if (typeof globalThis.process !== 'undefined') globalThis.process.exit(1);
  throw new Error(summary);
}
console.log(summary);
