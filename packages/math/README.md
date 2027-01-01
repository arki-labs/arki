# @arki/math

> Exact decimals, fractions, statistics, units, finance and more for TypeScript, with float64 where speed matters.

Exact decimals, fractions, statistics, units, finance and more for TypeScript. Its one dependency is `@arki/failure`.

Use it when `0.1 + 0.2 !== 0.3` would be a bug: money, measurements and calculators.

- [Install](#install), [Quick start](#quick-start), [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support) and [Common tasks](#common-tasks)
- [Two layers, by design](#two-layers-by-design) and [Accuracy](#accuracy)
- [Failure behaviour](#failure-behaviour), [Limits](#limits) and [Public imports](#public-imports)
- [Documentation](#documentation) and [Support](#support)

## Install

```sh
bun add @arki/math
npm install @arki/math
deno add npm:@arki/math
```


## Quick start

Total an invoice exactly. Only the tax step rounds, and it says how.

```ts run
import { decimal } from '@arki/math/decimal';

type InvoiceLine = { readonly price: string; readonly quantity: number };

/** Totals an invoice exactly. Only the tax step rounds, and it says how. */
export function invoiceTotals(lines: readonly InvoiceLine[], taxRate: string) {
  const subtotal = lines.reduce((total, line) => total.plus(decimal(line.price).times(line.quantity)), decimal(0));
  const tax = subtotal.times(taxRate).toScale(2, 'halfEven');
  return { subtotal: subtotal.toString(), tax: tax.toString(), total: subtotal.plus(tax).toString() };
}

invoiceTotals(
  [
    { price: '19.99', quantity: 3 },
    { price: '0.10', quantity: 3 },
  ],
  '0.19',
);
// { subtotal: '60.27', tax: '11.45', total: '71.72' }
```

Float math gives `60.269999999999996` here. `Decimal` gives `60.27`.

Float math gives `60.269999999999996` here. `Decimal` gives `60.27`.

`toScale(2)` without a rounding mode throws when it would drop digits. This is on purpose: you choose how to round.


## When not to use this

- You need symbolic algebra or expression parsing. Use `@arki/expr` and `@arki/cas`, built on this package.
- You need money with a currency. Use `@arki/money`. It builds on this package: same rounding modes, same error family, and it accepts `Decimal` and `Rational` as amounts.
- You need sparse matrices or big numerical linear algebra. `linear-algebra` works on plain arrays of float64.
- You need arbitrary-precision trigonometry. `complex`, `geometry` and the rest of the numeric layer are float64.
- You only add and compare small integers. Plain `number` is enough.

## Runtime support

Runs on Node 22+, Bun, Deno, browsers and React Native (Hermes). See [Runtime support](docs/runtimes.md) for the tested versions and the Hermes `Intl` limits.

## Common tasks

### Add decimals exactly

```ts run
import { decimal } from '@arki/math/decimal';

decimal('0.1').plus(decimal('0.2')).toString(); // '0.3'
```

### Add fractions exactly

```ts run
import { ratio } from '@arki/math/rational';

ratio(1, 3).plus(ratio(1, 6)).toString(); // '1/2'
```

### Summarize numbers

```ts run
import { mean, median } from '@arki/math/stats';

mean([1, 2, 3, 4]); // 2.5
median([1, 2, 3, 10]); // 2.5
```

## Two layers, by design

**Exact types** for money, measurements, calculators — anything where
`0.1 + 0.2 !== 0.3` is a bug:

```ts
import { decimal } from '@arki/math/decimal';
import { ratio } from '@arki/math/rational';

decimal('0.1').plus('0.2').toString(); // '0.3'
decimal('19.99').times(3).toString(); // '59.97'  (scale is kept: 1.10 × 3 = 3.30)
decimal(1).dividedBy(8).toString(); // '0.125'  (exact, so no rounding needed)
decimal(1).dividedBy(3); // throws RoundingNecessaryError — say how to round:
decimal(1).dividedBy(3, { scale: 4, rounding: 'halfEven' }).toString(); // '0.3333'

ratio(1, 3).plus(ratio(1, 6)).toString(); // '1/2'
ratio('0.(3)').eq(ratio(1, 3)); // true  — repeating decimals parse
ratio('3.14159265').approximate(1000).toString(); // '355/113'
```

**Plain-number helpers** for UI, geometry, charts — fast float math with
the sharp edges filed off:

```ts
import { clamp, inRange, lerp, round, roundTo } from '@arki/math/number';

round(1.005, 2); // 1.01  — rounds the number you typed, not its binary approximation
round(2.5, 0, 'halfEven'); // 2
roundTo(127.3, 5); // 125
clamp(105, 0, 100); // 100
lerp(0, 10, 0.5); // 5
inRange(5, 0, 5); // false — default bounds are [min, max)
```

Nothing in this package returns `NaN` or `null` to signal failure. Every
deliberate failure is a typed error under `MathError`; wrong runtime types
throw `MathTypeError`, a `TypeError` with a code.

## Accuracy

Every claim is checked by a test against independent reference data: mpmath for `decimal-math`, the special functions (Bessel included) and the distributions, and the NIST StRD certified values for statistics and regression. The guarantees come in three kinds: exact, correctly rounded, and accurate to a stated bound. The table of every row, with its evidence, is in [Accuracy](docs/accuracy.md).

Benchmarks are in [Benchmarks](docs/benchmarks.md).

## Failure behaviour

Every error has a stable `code` (`ARKI_MATH_E001` to `E016`, also exported as `MATH_ERROR_CODES`) and a one-sentence `remediation`. Match on the code, never on the message.

Wrong runtime types throw `MathTypeError`. It extends the built-in `TypeError`, not `MathError`. Its codes are in `MATH_TYPE_ERROR_CODES`:

- `ARKI_MATH_E012`: an argument has the wrong type, such as a string where a number was needed.
- `ARKI_MATH_E013`: a `number` and a `bigint` were mixed in one call.
- `ARKI_MATH_E014`: a function you passed to `findRoot`, `integrate` or `derivative` returned something that is not a number.
- `ARKI_MATH_E015`: a `Decimal`, `Rational`, `Complex` or `NumberValue` was used as a plain number (`decimal('2') + 1`).
- `ARKI_MATH_E016`: `new Decimal()`, `new Rational()` or `new Complex()` was called directly.

```ts
import { decimal } from '@arki/math/decimal';
import { MathError, RoundingNecessaryError } from '@arki/math/errors';

try {
  decimal(1).dividedBy(3);
} catch (error) {
  if (error instanceof RoundingNecessaryError) {
    /* ask for a scale */
  }
  if (error instanceof MathError) {
    /* any failure from this package */
  }
}
```

Parsers return, builders throw. Outside text (a form field, a query string,
an import) goes through `parseNumber`, `parseDecimal`, `parseComplex` or
`fromBase`. Each returns the value or a typed failure from `@arki/failure`,
and never throws for bad text:

| Code                       | Failure            | When                                                                                       |
| -------------------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| `math.invalid_number`      | `InvalidNumber`    | the text is not a number in the parser's syntax, locale or base                            |
| `math.number_out_of_range` | `NumberOutOfRange` | past 10 000 digits, an exponent or scale past ±10 000, or past the float range of a number |
| `math.invalid_currency`    | `InvalidCurrency`  | a currency code given to `formatCurrency` or `formatCompact` is not three ASCII letters    |

```ts
import { isFailure } from '@arki/failure';
import { parseDecimal } from '@arki/math/parse';

const amount = parseDecimal('1.234,56', { locale: 'de-DE' });
const shown = isFailure(amount) ? `rejected: ${amount.code}` : amount.toString(); // '1234.56'
```

Builders (`decimal('1.5')`, `ratio('1/3')`, `complex('3+4i')`) take text you
control and throw. Arithmetic throws the documented errors below.

| Code             | Error                      | When                                                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ARKI_MATH_E001` | `NumberFormatError`        | a string is not a number in the accepted syntax                                                                                                                                                                                                                                                                                |
| `ARKI_MATH_E002` | `InvalidArgumentError`     | reversed bounds, negative step, p out of range, …                                                                                                                                                                                                                                                                              |
| `ARKI_MATH_E003` | `DivisionByZeroError`      | division by zero, zero to a negative power                                                                                                                                                                                                                                                                                     |
| `ARKI_MATH_E004` | `RoundingNecessaryError`   | an exact result needs rounding and no mode was given                                                                                                                                                                                                                                                                           |
| `ARKI_MATH_E005` | `NumericRangeError`        | non-finite, unsafe integer, overflow or underflow                                                                                                                                                                                                                                                                              |
| `ARKI_MATH_E006` | `EmptyDataError`           | a statistic of an empty (or too small) data set                                                                                                                                                                                                                                                                                |
| `ARKI_MATH_E007` | `ResourceLimitError`       | more than 10 000 digits, or an exponent beyond ±10 000                                                                                                                                                                                                                                                                         |
| `ARKI_MATH_E008` | `UnsupportedFeatureError`  | the runtime's `Intl` lacks a feature the call relies on                                                                                                                                                                                                                                                                        |
| `ARKI_MATH_E009` | `SingularMatrixError`      | `solve`/`inverse` met a matrix singular to working precision                                                                                                                                                                                                                                                                   |
| `ARKI_MATH_E010` | `ConvergenceError`         | the `cause` of the `NotConverged` failure (`orNotConverged` from `@arki/math/errors` turns the throw into it) that `polynomialRoots`, eigenvalues, SVD, `integrate`, `limit` and the root finders return (`.iterations`; `RootConvergenceError`, `IntegrationConvergenceError`, `ExtrapolationConvergenceError` carry `.best`) |
| `ARKI_MATH_E011` | `NotPositiveDefiniteError` | `choleskyDecompose` met a matrix that is not positive definite                                                                                                                                                                                                                                                                 |

## Observability

Pure computation: no I/O, so no spans or metrics.

## Limits

Every `Decimal` and `Rational` — input or result — has at most 10 000 digits
(integer digits plus scale) and an exponent magnitude of at most 10 000;
anything larger throws `ResourceLimitError`, early from an estimate and exactly
on the result. Internal guard digits do not count, so `PI(9999)` is the largest
π, and every value the library returns parses back from its own `toString()`.
No bigint the library builds passes 18 000 digits (60 000 bits), on every
runtime: Hermes V1 (React Native) throws `Maximum BigInt size exceeded` past
about 19 690 digits (measured 2026-10-30 on 250829098.0.17), so the cap is the
same everywhere. Every operation checks its intermediate from an estimate before
building it and throws `ResourceLimitError`. In practice two 10 000-digit
operands cannot be multiplied, roots reach about 9 000 digits (`sqrt(2, { scale:
8998 })` is the last), `exp`, `ln`, `log` and non-integer `pow` about 8 900, and
bigint `factorial` (up to n = 5 450), `permutations`, `combinations` and `lcm`
allow results up to 18 000 digits; `fibonacci` and `fromBase` keep 10 000. These
are resource guards against hostile input, not precision settings — within
them, arithmetic is exact.

Boundary example: a `Decimal` with 10 000 digits is the largest allowed. One more digit throws `ResourceLimitError`.

```ts run
import { decimal } from '@arki/math/decimal';
import { ResourceLimitError } from '@arki/math/errors';

decimal('9'.repeat(10_000)); // the largest allowed
let limited = false;
try {
  decimal('9'.repeat(10_001));
} catch (error) {
  limited = error instanceof ResourceLimitError;
}
if (!limited) throw new Error('10 001 digits must throw ResourceLimitError');
```

## Public imports

| Import | What it gives you | Page |
| --- | --- | --- |
| `@arki/math` | All modules except `linear-algebra`, from one import. Prefer the subpaths in apps (smaller bundles); the root is fine for scripts. |  |
| `@arki/math/decimal` | Exact decimals that keep their scale: `decimal()` and `Decimal`. | [decimal](docs/modules/decimal.md) |
| `@arki/math/rational` | Exact fractions on `bigint`: `ratio()` and `Rational`. | [rational](docs/modules/rational.md) |
| `@arki/math/number` | Everyday float helpers: clamp, lerp, rounding, ranges and approximate equality. | [number](docs/modules/number.md) |
| `@arki/math/integer` | Integer math: gcd, factorial, primes, modular arithmetic and base conversion. | [integer](docs/modules/integer.md) |
| `@arki/math/stats` | Descriptive statistics: mean, median, percentile, variance, correlation and confidence intervals. | [stats](docs/modules/stats.md) |
| `@arki/math/units` | Unit conversion in 22 categories, with exact ratios. | [units](docs/modules/units.md) |
| `@arki/math/finance` | Loan and investment math on `Decimal`: payment, amortization, present value and rate of return. | [finance](docs/modules/finance.md) |
| `@arki/math/finance/float` | The same finance verbs on plain `number`. | [finance](docs/modules/finance.md) |
| `@arki/math/distributions` | Probability distributions: normal, Student t, chi-square, binomial, Poisson and more. | [distributions](docs/modules/distributions.md) |
| `@arki/math/special` | Bessel functions of integer order. | [special](docs/modules/special.md) |
| `@arki/math/geometry` | Triangles, circles, polygons, solids and distances. | [geometry](docs/modules/geometry.md) |
| `@arki/math/linear-algebra` | Solve, invert and decompose matrices on plain arrays. Subpath only, because its short names would clash at the root. | [linear-algebra](docs/modules/linear-algebra.md) |
| `@arki/math/complex` | Complex numbers: arithmetic, polar form and functions. | [complex](docs/modules/complex.md) |
| `@arki/math/polynomial` | Evaluate polynomials, differentiate them and find roots. | [polynomial](docs/modules/polynomial.md) |
| `@arki/math/decimal-math` | Correctly rounded `sqrt`, `exp`, `ln`, `pow`, `PI` and `E` on `Decimal`. | [decimal-math](docs/modules/decimal-math.md) |
| `@arki/math/words` | Numbers as words and ordinals; English built in. | [words](docs/modules/words.md) |
| `@arki/math/words/de` | German words for numbers. | [words](docs/modules/words.md) |
| `@arki/math/words/es` | Spanish words for numbers. | [words](docs/modules/words.md) |
| `@arki/math/words/fr` | French words for numbers. | [words](docs/modules/words.md) |
| `@arki/math/words/it` | Italian words for numbers. | [words](docs/modules/words.md) |
| `@arki/math/words/ro` | Romanian words for numbers. | [words](docs/modules/words.md) |
| `@arki/math/format` | Format numbers, currency, percents, compact numbers and file sizes. | [format](docs/modules/format.md) |
| `@arki/math/parse` | Parse locale-aware numbers and decimals. | [parse](docs/modules/parse.md) |
| `@arki/math/random` | Seeded random numbers, shuffle and sample. | [random](docs/modules/random.md) |
| `@arki/math/fluent` | `num()`: a chainable wrapper for plain numbers. | [fluent](docs/modules/fluent.md) |
| `@arki/math/rounding` | The rounding modes. | [rounding](docs/modules/rounding.md) |
| `@arki/math/roots` | Find roots of a function, with an error estimate. | [roots](docs/modules/roots.md) |
| `@arki/math/integrate` | Numerical integration, including infinite intervals. | [integrate](docs/modules/integrate.md) |
| `@arki/math/differentiate` | Numerical derivatives and limits, with an error estimate. | [differentiate](docs/modules/differentiate.md) |
| `@arki/math/errors` | `MathError` and its subclasses. | see [Failure behaviour](#failure-behaviour) |

Not here, on purpose: symbolic algebra and expression parsing (see `@arki/expr` and `@arki/cas`), sparse matrices, and arbitrary-precision trigonometry.

## Documentation

- [Accuracy](docs/accuracy.md): what is exact, what is correctly rounded, and the reference data behind each claim.
- [Module pages](docs/modules/decimal.md): one page per module, linked from [Public imports](#public-imports).
- [Benchmarks](docs/benchmarks.md): speed against other libraries.
- [Runtime support](docs/runtimes.md): tested runtimes and versions.
- [Agent guide](docs/agent-guide.md): the model, the task map and the rules.
- [llms.txt](llms.txt): the short index for agents.
- [CHANGELOG](CHANGELOG.md): what changed in each version.

## Support

Report a bug or ask a question in the [Arki issue tracker](https://github.com/arki-labs/arki/issues). Include the module, the input and the error `code`.

## License

MIT
