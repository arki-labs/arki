# @arki/expr

A safe expression language on [`@arki/math`](../math): a hand-written parser for user-typed formulas (`2x^2 + sin(x)`, `|x - 1|`, `√2`, `1/2x`), a typed and versioned AST with source spans, and canonical printing for storage. The root entry holds no numeric code; evaluation lives in domain entries (`@arki/expr/float`, `@arki/expr/decimal`, `@arki/expr/rational`, `@arki/expr/complex`), and `@arki/expr/latex` prints LaTeX. The `excel` language (`@arki/expr/excel`) reads Excel formulas and evaluates 194 of Excel's functions. The design is specified in `docs/rfcs/2026-10-14-arki-expr.md`.

## Install

```sh
bun add @arki/expr @arki/math
```

## Quick start

Parse a formula a user typed, print it in the form you store, then evaluate it in the domain you pick.

```ts run
import { parse, print } from '@arki/expr';
import { evaluate } from '@arki/expr/decimal';
import { orThrow } from '@arki/failure';

const stored = print(orThrow(parse('2x^2 + sin(x)')));
if (stored !== '2 * x^2 + sin(x)') throw new Error(`unexpected canonical form: ${stored}`);

const sum = evaluate('0.1 + 0.2').toString();
if (sum !== '0.3') throw new Error(`decimal sum drifted: ${sum}`); // not 0.30000000000000004
```

The longer example below shows names, warnings, other syntaxes and errors.

### More parsing

```ts
import { decimalComma, names, parse, print } from '@arki/expr';
import { orThrow } from '@arki/failure';

const expr = orThrow(parse('2x^2 + sin(x)'));
print(expr); // '2 * x^2 + sin(x)' — the canonical form to store
print(expr, { style: 'display' }); // '2x^2 + sin(x)'
names(expr); // { variables: ['x'], constants: [], functions: ['sin'] }

orThrow(parse('1/2x')).warnings[0]?.hint; // 'write (1/2)x or 1/(2x)'
print(orThrow(parse('log(0,5; 2)', { syntax: decimalComma }))); // 'log(0.5, 2)'

// parse('foo(x)') returns InvalidExpression; its cause is ParseError { code: 'not-a-function', span: { start: 0, end: 3 } }
```

`walk(node, visit)` visits a parsed tree parent first, left to right; return `false` from `visit` to skip that node's children. It uses a loop, so deep trees never overflow the stack. `syntaxFor(locale)` picks the `decimalComma` preset for locales that write `1,5`, and `canonical` otherwise. It throws `UnsupportedFeatureError` where `Intl.NumberFormat#formatToParts` is missing (Hermes on iOS); pass a preset there.

### Calculator input: `x`, `:` and `%`

`n%` is the spreadsheet percent, always on: `n / 100` in every domain. `20%` is 0.2, `200*20%` is 40, `200-20%` is 199.8 (not 180), `50%*50%` is 0.25. It binds tighter than `^`, like the percent of a spreadsheet: `10^200%` is `10^2`. Postfix `!` and `%` apply left to right, so `5!%` is 1.2, `20%%` is 0.002 and `20%!` is the factorial of 0.2 (a failure in the exact domains, which take integer factorials only). A number after `%` is an error, never a modulo: `20%3` is rejected.

Two optional marks on the syntax read what a shopper types on a calculator. `times: 'x'` reads `x` and `X` as `*` when they start a word; an `x` inside a word stays part of it, so `exp`, `max` and `fix` keep working. With it on, `x` is never a variable. `divide: ':'` reads `:` as `/`. Both are input only: `print` stores `*` and `/`, so the stored text reads back without the marks. Error spans point into the typed text.

```ts run
import { defineSyntax, parse, print } from '@arki/expr';
import { evaluate } from '@arki/expr/decimal';
import { orThrow } from '@arki/failure';

const calculator = defineSyntax({ decimal: '.', separator: ',', times: 'x', divide: ':' });
const total = orThrow(evaluate('19.99x3', { syntax: calculator })).toString();
if (total !== '59.97') throw new Error(`times mark drifted: ${total}`);
const stored = print(orThrow(parse('10:4 + 200*20%', { syntax: calculator })));
if (stored !== '10 / 4 + 200 * 20%') throw new Error(`stored form drifted: ${stored}`);
```

A name followed by `(` is a call only when the language registers it as a function. To read a variable before `(` as a product (`x(y+1)`), pass the variables: `parse('x(y+1)', { variables: ['x', 'y'] })`.

## When not to use this

- You need symbolic algebra (simplify, differentiate, factor). Use `@arki/cas`, which builds on this package.
- You need a full programming language: member access, strings, assignment or imports. This grammar has none of them, by design.
- You evaluate trusted numeric code in a hot loop and do not take user text. Write a plain function.
- You need matrices or units inside the expression. The language has numbers, names and functions only.

## Runtime support

Pure TypeScript with no `eval`, no `new Function`, and no Node built-ins. It runs wherever `@arki/math` runs: Node, Bun, Deno, browsers and Hermes. The depending `@arki/math` package carries the cross-engine results table.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | pass | V1 250829098.0.17 | 2026-11-05 |
<!-- runtimes:end -->

## Public imports

| Import                | What it gives you                                                                      |
| --------------------- | -------------------------------------------------------------------------------------- |
| `@arki/expr`          | `parse`, `parseEquation`, `print`, `names`, `fromJSON`, languages, failures and errors |
| `@arki/expr/float`    | `compile`, `compileEquation`, `evaluate` on `number`                                   |
| `@arki/expr/decimal`  | The same verbs on `Decimal`, with `scale` and `rounding`                               |
| `@arki/expr/rational` | The same verbs on `Rational`, never rounding                                           |
| `@arki/expr/complex`  | The same verbs on `Complex`                                                            |
| `@arki/expr/latex`    | `toLatex`                                                                              |
| `@arki/expr/excel` | `excel`, the Excel language with names only (parse and print with it), `excelError`, `ExcelError`, `excelDomains(name)` (the domains that implement a function, read from the bound tables; it loads them) |
| `@arki/expr/excel/float` | `excel` bound to the float domain: `evaluate(text, { language: excel })` from `@arki/expr/float`. `defineLanguage({ extends: excel, functions })` keeps the bound functions; only the new names need `options.functions`. `f.sample` marks an Excel error value as a gap (`NaN`) |
| `@arki/expr/excel/decimal` | `excel` bound to the Decimal domain; a function with no exact meaning is `not-in-domain` |
| `@arki/expr/excel/rational` | `excel` bound to the Rational domain; a function with no exact meaning is `not-in-domain` |

The Excel functions live in five tables, one per Excel category, each with Excel's signature in a comment: `src/excel/math-trig/names.ts`, `statistical/names.ts`, `financial/names.ts`, `engineering/names.ts` and `compatibility/names.ts`. The type `ExcelFunction` is the union of their names; `excelDomains(name)` says which domains implement one.

## Failure behaviour

Parsers of outside values return, builders throw. Nothing returns `NaN`, `Infinity` or a half-built value.

- **`parse(text)`, `parseEquation(text)` and `fromJSON(stored)`** read outside text or stored JSON, so they return the tree or a failure from `PARSE_FAILURES`: `InvalidExpression` (`expr.invalid_text`) or `ExpressionOverBudget` (`expr.over_budget`). The thrown `ParseError` or `ExprLimitError` is kept as `cause`: `cause.span` places the caret, `cause.code` says why (`unexpected-token`, `unknown-name`, `arity`, `not-in-domain`, and the others in `ParseErrorCode`), `cause.expected` lists what would fit. Show the user the span; do not retry the same text. Code that parses text it wrote itself uses `orThrow(parse(text))` from `@arki/failure`.
- **`evaluate(text)`** in every domain reads outside text, so it returns the value or a failure from `EVALUATE_FAILURES` (the parse failures, then `NoValue`): `InvalidExpression` (`expr.invalid_text`), `ExpressionOverBudget` (`expr.over_budget`) or `NoValue` (`expr.no_value`, for example `0^i` or `1/0`). The thrown error is kept as `cause`, so `cause.span` still places the caret.
- **`syntaxFor(locale)`** returns `InvalidLocale` (`expr.invalid_locale`) for a tag `Intl` rejects, and reads the mark with `format`, so Hermes on iOS works without `formatToParts`.
- **`parseSyntax(stored)`** reads a stored setting and returns `InvalidSyntax` (`expr.invalid_syntax`), also for a `times` other than `'x'` or a `divide` other than `':'`. `defineSyntax` is the builder for syntax written in code and throws.

`compile`, `compileEquation`, `defineLanguage` and compiled functions are builders: they take a tree or a definition that code made, so they throw. A bug in the call (a non-string text, a language that `defineLanguage` did not build) throws from the parsers too.

- **A name or arity the language rejects at compile:** `ParseError` (`unknown-name`, `name-conflict`, `not-in-domain`, `arity`) with `span`. The tree came from `parse`, so a user's text that reaches this was already accepted; show the span.
- **Over a budget at compile or evaluation:** `ExprLimitError` with `budget`, `limit` and `actual`. Reject the input or raise the budget on purpose.
- **A value with no result** (`sqrt(-1)`, `x/0`, overflow): the typed errors of `@arki/math` (`InvalidArgumentError`, `DivisionByZeroError`, `NumericRangeError`). In the Decimal and Rational domains a step that would round throws `RoundingNecessaryError` until you pass a rounding mode.
- **Plot gaps:** `f.sample` is the one call that returns `NaN`, and only to mark a point with no value.
- **Excel error values:** an Excel function throws `ExcelError` (code `ARKI_EXPR_E001`) for a value Excel shows as an error, with `value` set to `'#DIV/0!'`, `'#NUM!'`, `'#N/A'` or `'#VALUE!'`. `excelError(failureOrError)` maps a failure from `evaluate`, or a thrown error, to the value Excel shows: `ExcelError` to its `value`, `DivisionByZeroError` and `EmptyDataError` to `#DIV/0!`, `NumericRangeError`, `InvalidArgumentError` and `ConvergenceError` to `#NUM!`, an `unknown-name` or `not-a-function` `ParseError` to `#NAME?`, anything else to `undefined`. `f.sample` on an Excel language marks each of those points as a gap.

Branch on the failure at the edge where users type. Let the other errors reach your error boundary.

## Observability

Pure computation: no I/O, so no spans or metrics.

## Limits

Every input has a budget. A text or stored AST that goes over one is returned as `ExpressionOverBudget` (`cause` is the `ExprLimitError`); a compile or call that goes over one throws `ExprLimitError`. Either way it stops before the costly work starts.

| Budget                               | Default                   | Checked                                                                                                                                                                       |
| ------------------------------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `length`, `tokens`, `depth`, `nodes` | 10 000, 5 000, 256, 5 000 | while parsing, in `fromJSON`, and `depth` again in `compile`, `print` and `toLatex`                                                                                           |
| `steps`                              | 10 000 000                | statically: nodes (plus each function's declared `cost`, and its `extraCost(args)` read from the argument nodes at compile) per call, times the points for `sample`           |
| `digits` (exact domains)             | 1 000                     | literal digits at compile; a power (≈ exponent × digits of the base) or factorial (log-gamma) result before computing it: `9^9^9` and `10000!` throw `ExprLimitError` at once |

`sample` checks `{ signal }` every 1 024 points. Compiled functions are closures: no `eval`, no `new Function`. Bundle budgets (min + gzip, checked by `size-limit` in `test`): root ≤ 6 kB, root + float ≤ 15 kB, latex ≤ 3 kB; root + decimal, root + rational and root + complex ≤ 10 kB each with `@arki/math` left out (the 6 kB core budget plus 4 kB of domain glue), and the full cost with the `@arki/math` subpaths they import is gated too (≈ 17.4 kB decimal, ≈ 14.7 kB rational, ≈ 13 kB complex).

The Excel entries are gated the same way: the names-only `@arki/expr/excel` at 12.2 kB (it installs the array support, which needs the parser), and root + domain + `excel/<domain>` at 50.4 kB for float, 29.8 kB (glue) and 42.5 kB (full) for Decimal, 25.1 kB and 34 kB for Rational. The array code loads only with the excel language; the other entries carry about 100 to 200 B for the hook and its "Array constants need the excel language" error.

**Size budgets re-baselined 2026-10-30** (founder decision). `.size-limit.json` limits are the measured gzip size rounded up to the next 100 B, plus 5%, rounded up to the next 50 B; the figures quoted in the sentence above are the older ones. Why: typed parse failures from @arki/failure add the defineFailure core to entries that parse. Commits: 5d5b7b14a1, 420db90f62, 8323e0c892, 0b70840f74.

A function whose work grows with an argument declares `extraCost(args)` next to `cost` in its `defineLanguage` definition. It reads the argument nodes at compile and returns a non-negative integer; an argument that is not a literal counts at its worst case, since the budget is checked before any call runs. A result that is negative or not an integer throws `InvalidArgumentError`: it is a bug in the definition.

```ts run
import type { Node } from '@arki/expr';
import { defineLanguage, ExprLimitError, parse, scientific } from '@arki/expr';
import { compile } from '@arki/expr/float';
import { orThrow } from '@arki/failure';

// repeat(x, n) does n units of work: a literal n counts n steps, anything else its worst case, 1000.
const repeatCost = (args: readonly Node[]) => (args[1]?.kind === 'number' ? Number(args[1].raw) : 1000);
const lang = defineLanguage({ extends: scientific, functions: { repeat: { arity: 2, extraCost: repeatCost } } });
const options = { language: lang, variables: ['x'], functions: { repeat: (x: number) => x } } as const;
compile(orThrow(parse('repeat(x, 10)', { language: lang })), { ...options, limits: { steps: 100 } }); // fits
try {
  compile(orThrow(parse('repeat(x, 500)', { language: lang })), { ...options, limits: { steps: 100 } });
  throw new Error('repeat(x, 500) fit a budget of 100 steps');
} catch (error) {
  if (!(error instanceof ExprLimitError)) throw error;
}
```

The Excel language has these limits of its own:

- **VDB** walks its periods one by one, so a call counts one step per period up to `end_period` against `steps`; there is no fixed period cap. With `end_period` not a literal, a literal `life` bounds it. With neither a literal, no budget holds the call and `compile` throws `ExprLimitError`: write `life` or `end_period` into the formula.
- **BESSELI, BESSELJ, BESSELK, BESSELY** take orders up to 100 000 (`MAX_BESSEL_ORDER` in `@arki/math/special`); a larger order is `#NUM!`. A call counts its order against `steps`, an order that is not a literal at 100 000.
- **CHISQ.INV.RT** computes `quantile(1 - p)`, because `@arki/math` has no inverse survival function: below p ≈ 1e-8 the result loses accuracy. F.INV.RT is exact (it swaps the degrees of freedom).
- **RATE** returns the rate where Excel shows `#NUM!`: Excel stops after 20 Newton steps, this solver takes up to 100 and then bisects, and accepts a rate only when the payment equation holds to 1e-10. With no rate at all it is still `#NUM!`.
- **IRR** does the same: where Excel's 20 steps from the guess do not settle but a rate exists, it returns the rate (net present value 0 to 1e-10 of its terms). No sign change, fewer than two values or no rate at all is `#NUM!`. A call counts the search steps per array value against `steps`.
- **MDETERM** takes a square array of at most 73 rows (a larger one is `#VALUE!`) and counts n³ steps for n rows, the cost of its elimination. In Decimal and Rational the determinant is exact.

Boundary example: a text of 10 001 characters returns `ExpressionOverBudget` whose `cause` is an `ExprLimitError` with `budget: 'length'`, `limit: 10000` and `actual: 10001`. A text of 10 000 characters parses.

```ts run
import { ExprLimitError, parse } from '@arki/expr';
import { isFailure, orThrow } from '@arki/failure';

orThrow(parse('x'.repeat(10_000))); // parses
const tooLong = parse('x'.repeat(10_001));
if (!isFailure(tooLong) || tooLong.code !== 'expr.over_budget' || !(tooLong.cause instanceof ExprLimitError)) {
  throw new Error('the length budget did not trip at 10 001');
}
const { budget, limit, actual } = tooLong.cause;
if (budget !== 'length' || limit !== 10_000 || actual !== 10_001)
  throw new Error('the length budget has the wrong numbers');
```

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map and the rules.
- [llms.txt](llms.txt): the short index for agents.
- [CHANGELOG](CHANGELOG.md): what changed in each version.
- Design: `docs/rfcs/2026-10-14-arki-expr.md` in the Arki workspace.

## Support

Report a bug or ask a question in the [Arki issue tracker](https://github.com/arki-labs/arki/issues). Include the expression text, the domain and the error `code`.

## Security model

The language can only do what the host registered. The grammar has no member access, indexing, strings, assignment or imports; function and constant names resolve through private `Map`s, so `constructor`, `__proto__` or `toString` are names that are not there. The lexer is a single hand-written pass with no regular expressions, and every input is bounded before the expensive work: length before lexing, tokens while lexing, tree depth and node count while parsing (a 100 000-paren input throws `ExprLimitError`, never `RangeError`). Stored ASTs are re-validated by `fromJSON`, field by field and against the same budgets. There is no `eval` and no `new Function`.

## Float (`@arki/expr/float`)

```ts
import { parse, parseEquation } from '@arki/expr';
import { compile, compileEquation, evaluate } from '@arki/expr/float';
import { orThrow } from '@arki/failure';

evaluate('2^10 - 1'); // 1023, for the keypad
evaluate('sin(90)', { angle: 'deg' }); // 1

const xs = new Float64Array([0, 0.5, 1]);
const out = new Float64Array(xs.length);
const f = compile(orThrow(parse('2x^2 + sin(x)')), { variables: ['x'] });
f({ x: 1.5 }); // typed errors, never NaN or Infinity
f.at(1.5); // one variable, no scope object
f.sample(xs, out); // Float64Array in and out; NaN marks a gap in a plot

const { left, right, difference } = compileEquation(orThrow(parseEquation('x^2 = 2x')), { variables: ['x'] });
```

- **Errors, not NaN.** `f()` and `f.at()` throw `@arki/math`'s errors: `sqrt(-1)` and `ln(0)` are `InvalidArgumentError`, `x/0` is `DivisionByZeroError`, overflow is `NumericRangeError`. `sample` is the only call that returns `NaN`: it marks a point with no value.
- **Names resolve at compile.** A declared variable or a constant wins; otherwise a multi-letter name splits into declared letters (`xy` → `x·y`, listed in `f.readings`); otherwise `unknown-name` with a span. Declaring `pi` as a variable is `name-conflict`. `a/bc` read as `a/(b·c)` adds a `split-after-division` warning.
- **Degrees** apply to forward-trig arguments and inverse-trig results at any depth; multiples of 90° are exact (`sin(180°)` is `0`, `tan(90°)` is an error).
- **Host names.** Pass the language to `compile`; the types then require an implementation for every function and constant it adds to `scientific`. Host functions receive numbers only.

## Decimal (`@arki/expr/decimal`)

```ts
import { parse } from '@arki/expr';
import { compile, evaluate } from '@arki/expr/decimal';
import { orThrow } from '@arki/failure';

evaluate('0.1 + 0.2').toString(); // '0.3' — literals are read from their text

const price = compile(orThrow(parse('base * (1 + rate)')), {
  variables: ['base', 'rate'],
  scale: 2,
  rounding: 'halfEven',
});
price({ base: '19.99', rate: '0.19' }).toString(); // '23.7881' — multiplication never rounds
compile(orThrow(parse('total / 3')), { variables: ['total'], scale: 2, rounding: 'halfEven' })({
  total: '10',
}).toString(); // '3.33'
compile(orThrow(parse('1/3 * 3')), { scale: 4, rounding: 'halfEven' }).detailed(); // { value: 0.9999, exact: false } — show ≈
```

- **Exact or rounded where you said.** `+ - *` and integer powers never round. `/` is exact when the quotient terminates (`1/8` is `0.125` at any scale) and otherwise rounds to `{ scale, rounding }`. Functions — `sqrt cbrt nthRoot exp ln log log10 log2`, non-integer powers — and the constants `pi`, `e` return their correctly rounded value at `scale` (default 20).
- **The default rounding is `'unnecessary'`**, like `Decimal#dividedBy`: a step that would round throws `RoundingNecessaryError` until you choose a mode.
- **`f.detailed(scope)`** returns `{ value, exact }`; `exact` is false once any step rounded, including a folded constant such as `pi`.
- **No silent float.** Trigonometry and `i` are a compile-time `ParseError` `not-in-domain` pointing at the call. A host that wants float trig on decimals registers it as a host function and says so.
- `factorial` (integers only), `mod` (floored), `floor`, `ceil`, `round` (half away from zero), `fix`, `sign`, `abs` are exact. Scope values accept what `decimal()` accepts; host functions receive and return `Decimal`s.

## Rational (`@arki/expr/rational`)

```ts
import { evaluate } from '@arki/expr/rational';

evaluate('1/3 + 1/6').toString(); // '1/2'
evaluate('8^(2/3)').toString(); // '4'
evaluate('2^(1/2)'); // throws RoundingNecessaryError: the exact answer exists, a Rational cannot hold it
```

Never rounds. `sqrt`, `cbrt`, `nthRoot` and non-integer powers return a value only when it is rational. `exp`, the logarithms, trigonometry and `pi`, `e`, `i` are `not-in-domain` at compile, with no special cases such as `ln(1) = 0`; `e` and `i` are then free to be declared as variables. Same verbs as the other domains: `compile`, `compileEquation`, `evaluate`, `f(scope)`, `f.detailed` (always exact), `f.readings`, `f.warnings`, `f.variables`.

Both exact domains fold constant subtrees at compile and take `{ signal }` per call (`f(scope, { signal })`, `evaluate(text, { signal })`): it is checked before each operation on a value above 100 digits.

## Complex (`@arki/expr/complex`)

```ts
import { parse } from '@arki/expr';
import { compile, evaluate } from '@arki/expr/complex';
import { orThrow } from '@arki/failure';

evaluate('sqrt(-4)').toString(); // '2i'
evaluate('ln(-1)').toString(); // '3.141592653589793i'
evaluate('i^i').toString(); // '0.20787957635076193' (e^(-π/2))
compile(orThrow(parse('z^2 + 1')), { variables: ['z'] })({ z: { re: 0, im: 1 } }).toString(); // '0'
```

Values are `Complex` from `@arki/math/complex`: float64 parts, never exact, so `f.detailed()` always reports `exact: false`. Principal branches as `@arki/math/complex` defines them (C99 Annex G, Kahan's counter-clockwise rule on the cuts: `asin(2)` is `π/2 − 1.317i`, as in mathjs and Mathematica). On the real axis, wherever the float domain has a value, this domain returns exactly that value (`log10(1000)` is 3, `cos(90)` in degrees is 0); it leaves the axis only where float has no real answer (`sqrt(-2)`, `asin(2)`, `(-8)^(1/3)`).

- `i` is a constant: declaring a variable `i` is a `name-conflict` here, and only here.
- Functions: trigonometry, hyperbolics and their inverses (all with reciprocals), `exp ln log log10 log2 sqrt pow abs` (`abs` is a real-valued `Complex`). `cbrt` and `nthRoot` are `not-in-domain`: float's real root (`cbrt(-8) = -2`) and the principal root (`1 + 1.732i`) are different numbers, so neither is picked silently; write `x^(1/3)` for the principal one. `sign ceil floor round fix mod factorial gamma` (and `n!`) are `not-in-domain`: `@arki/math` has no complex definition for them.
- `angle: 'deg'` measures real angles: trigonometry takes a real argument and an inverse must return a real angle, computed as float does; anything else is `InvalidArgumentError`.
- Errors: `x/0` is `DivisionByZeroError`, overflow `NumericRangeError`, a pole (`ln(0)`, `cot(0)`) `InvalidArgumentError`. No result has a `NaN` or infinite part.
- Scope values and host constants: a `Complex`, a finite number (a real), or finite `{ re, im }` parts. Text is not a value; parse it. Host functions receive and return `Complex`es.
- Same verbs as the exact domains (`compile`, `compileEquation`, `evaluate`, `f(scope)`, `f.detailed`, `f.readings`, `f.warnings`, `f.variables`), the same compile budgets and constant folding.

## Excel (`@arki/expr/excel`)

```ts run
import { evaluate as evaluateDecimal } from '@arki/expr/decimal';
import { excelDomains, excelError } from '@arki/expr/excel';
import { excel as excelDecimal } from '@arki/expr/excel/decimal';
import { excel as excelFloat } from '@arki/expr/excel/float';
import { evaluate } from '@arki/expr/float';
import { orThrow } from '@arki/failure';

const payment = orThrow(
  evaluateDecimal('ROUND(PMT(0.05/12, 360, 200000), 2)', { language: excelDecimal, rounding: 'halfEven' }),
).toString();
if (payment !== '-1073.64') throw new Error(`PMT drifted: ${payment}`);

const domains = excelDomains('norm.s.dist'); // ['float']: no exact value, so not in Decimal or Rational
if (domains.join() !== 'float') throw new Error(`NORM.S.DIST domains drifted: ${domains.join()}`);

const root = evaluate('SQRT(-1)', { language: excelFloat });
if (typeof root === 'number' || excelError(root) !== '#NUM!') throw new Error('SQRT(-1) is not #NUM!');
```

- **Excel's reading.** Names in any case (`sum` stores as `SUM`), dotted names (`NORM.DIST`), `TRUE` and `FALSE`, and Excel's operator rules: `-2^2` is 4, `2^3^2` is 64, `0^0` is `#NUM!`. A function name without `(` reads as a variable. The extras of `scientific` that Excel rejects (`2x`, `5!`, `|x|`, `√`) stay accepted.
- **One import per domain.** `excel` from `@arki/expr/excel/float`, `/decimal` or `/rational` carries that domain's functions, so `evaluate(text, { language: excel })` needs no `functions` option. `@arki/expr/excel` holds the names only, for `parse` and `print`.
- **Float has all 235; the exact domains have the exact ones.** Decimal implements 128 and Rational 91. Elsewhere a function is `not-in-domain` at compile, never a silent float (law 7). Route a formula with `excelDomains(name)`: it reads the bound tables and loads every domain's code, so import it only where formulas are routed.
- **Extending.** `defineLanguage({ extends: excel, functions })` from a bound `excel` keeps its functions; only the new names need `options.functions`.
- **Ranges** (`A1:B2`) do not parse. Functions that take a range in Excel take their values as separate arguments (`SUM(1, 2, 3)`) or as an array constant.

### Array constants

`{1,2,3}` is a row, `{1;2;3}` a column and `{1,2;3,4}` two rows of two: `,` separates values and `;` ends a row. Values are number literals, signed literals and `TRUE` or `FALSE`. An array is an input only: it reaches the functions that take one, such as `SUMPRODUCT({1,2;3,4}, {5,6;7,8})`. Nothing spills, and an array anywhere else (under `+`, as a scalar argument, as the whole result) is the `misplaced-array` error: `parse` keeps the tree, `compile` throws a `ParseError` with that code, `evaluate` returns it as the `cause` of `InvalidExpression`, and `excelError` shows `#VALUE!`. A scalar where an array is taken is a 1×1 array, as in Excel.

- **Decimal comma.** When the syntax writes decimals with `,` (`decimalComma`), `.` separates the values of a row, as Excel does there: `{1,5.2,5;3.4}` is two rows, `[1.5, 2.5]` and `[3, 4]`.
- **TRUE and FALSE follow Excel per function.** Inside an array the value is 1 or 0, and the function decides as Microsoft documents: SUMPRODUCT counts them as 0 (`SUMPRODUCT({TRUE},{5})` is 0); SUM, PRODUCT, NPV, the statistical functions, IRR and MIRR skip them; the A variants (AVERAGEA, MAXA, STDEVA, VARA, …) count TRUE as 1 and FALSE as 0, and COUNTA counts them; the SUMX family and the paired statistics (CORREL, SLOPE) drop the pair; GCD, LCM, MULTINOMIAL, MDETERM, SERIESSUM and FVSCHEDULE show `#VALUE!`. A `TRUE` typed outside braces still counts as 1.
- **78 functions take arrays**, in every domain where they have an exact value (65 in Decimal, 53 in Rational). Every list function (`number1, [number2], …`) takes an array in each value position, so `SUM({1,2,3})` is `SUM(1,2,3)`: SUM, PRODUCT, SUMSQ, GCD, LCM, MULTINOMIAL, NPV's values, AVERAGE, MEDIAN, MAX, MIN, COUNT, the variances and deviations and their A variants, and the other list statistics. Math & trig: SUMPRODUCT, the SUMX family, SERIESSUM, MDETERM. Financial: IRR, MIRR, FVSCHEDULE. Statistical: percentiles, quartiles, ranks, LARGE and SMALL, CORREL, covariance, regression (SLOPE, INTERCEPT, RSQ, STEYX, FORECAST), PROB, TRIMMEAN and the tests (T, F, Z, chi-squared). Compatibility: their old names. Each category's table, with the argument positions that take arrays, is `src/excel/<category>/names.ts`.
- **Stored trees.** An array node makes the AST version 3. `fromJSON` reads a tree with an array only for a language with the `arrayConstants` rule (the `excel` language has it); other languages return `InvalidExpression`.

A host function takes arrays when its definition lists `arrayArguments` (positions, or `{ from: n }` for every argument from `n` on). Its implementation is `{ arrays: (...args) => value }`, an `ArrayFunction`: each array argument arrives as an `ArrayArgument` (`rows`, `columns`, row-major `values`, and `logical[i]`, true where value `i` was written `TRUE` or `FALSE`), a scalar as a plain value.

```ts run
import type { ArrayArgument, ArrayFunction } from '@arki/expr';
import { defineLanguage } from '@arki/expr';
import { excel } from '@arki/expr/excel/float';
import { evaluate } from '@arki/expr/float';

// TOTAL sums every value written as a number; TRUE and FALSE inside an array are skipped.
const numbers = (arg: number | ArrayArgument<number>) =>
  typeof arg === 'number' ? [arg] : arg.values.filter((_, index) => arg.logical[index] !== true);
const TOTAL: ArrayFunction<number> = { arrays: (...args) => args.flatMap(numbers).reduce((sum, value) => sum + value, 0) };

const language = defineLanguage({
  extends: excel,
  functions: { TOTAL: { arity: [1, 255], arrayArguments: { from: 0 } } },
});
const total = evaluate('TOTAL({1,2;3,TRUE}, 10)', { language, functions: { TOTAL } });
if (total !== 16) throw new Error(`TOTAL drifted: ${String(total)}`);

const product = evaluate('SUMPRODUCT({1,2;3,4}, {5,6;7,8})', { language: excel });
if (product !== 70) throw new Error(`SUMPRODUCT drifted: ${String(product)}`);
```

## LaTeX (`@arki/expr/latex`)

```ts
import { parse } from '@arki/expr';
import { toLatex } from '@arki/expr/latex';
import { orThrow } from '@arki/failure';

toLatex(orThrow(parse('sqrt(x)/2 + |x|'))); // '\\frac{\\sqrt{x}}{2} + \\left|x\\right|'
```

`\frac` for `/`, `^{}`, `\sqrt[n]{}`, `\sin`-style commands, `\pi`, `n!`, `n\%`, `\cdot` for an explicit `*` and juxtaposition for an implicit one. Host functions use their language `latex` command, otherwise `\operatorname{name}`.
