# @arki/expr

A safe expression language on [`@arki/math`](../math): a hand-written parser for user-typed formulas (`2x^2 + sin(x)`, `|x - 1|`, `√2`, `1/2x`), a typed and versioned AST with source spans, and canonical printing for storage. The root entry holds no numeric code; evaluation lives in domain entries (`@arki/expr/float`, `@arki/expr/decimal`, `@arki/expr/rational`, `@arki/expr/complex`), and `@arki/expr/latex` prints LaTeX. The design is specified in `docs/rfcs/2026-10-14-arki-expr.md`.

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

Branch on the failure at the edge where users type. Let the other errors reach your error boundary.

## Observability

Pure computation: no I/O, so no spans or metrics.

## Limits

Every input has a budget. A text or stored AST that goes over one is returned as `ExpressionOverBudget` (`cause` is the `ExprLimitError`); a compile or call that goes over one throws `ExprLimitError`. Either way it stops before the costly work starts.

| Budget                               | Default                   | Checked                                                                                                                                                                       |
| ------------------------------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `length`, `tokens`, `depth`, `nodes` | 10 000, 5 000, 256, 5 000 | while parsing, in `fromJSON`, and `depth` again in `compile`, `print` and `toLatex`                                                                                           |
| `steps`                              | 10 000 000                | statically: nodes (plus each host function's declared `cost`) per call, times the points for `sample`                                                                         |
| `digits` (exact domains)             | 1 000                     | literal digits at compile; a power (≈ exponent × digits of the base) or factorial (log-gamma) result before computing it: `9^9^9` and `10000!` throw `ExprLimitError` at once |

`sample` checks `{ signal }` every 1 024 points. Compiled functions are closures: no `eval`, no `new Function`. Bundle budgets (min + gzip, checked by `size-limit` in `test`): root ≤ 6 kB, root + float ≤ 15 kB, latex ≤ 3 kB; root + decimal, root + rational and root + complex ≤ 10 kB each with `@arki/math` left out (the 6 kB core budget plus 4 kB of domain glue), and the full cost with the `@arki/math` subpaths they import is gated too (≈ 17.4 kB decimal, ≈ 14.7 kB rational, ≈ 13 kB complex).

**Size budgets re-baselined 2026-10-30** (founder decision). `.size-limit.json` limits are the measured gzip size rounded up to the next 100 B, plus 5%, rounded up to the next 50 B; the figures quoted in the sentence above are the older ones. Why: typed parse failures from @arki/failure add the defineFailure core to entries that parse. Commits: 5d5b7b14a1, 420db90f62, 8323e0c892, 0b70840f74.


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

## LaTeX (`@arki/expr/latex`)

```ts
import { parse } from '@arki/expr';
import { toLatex } from '@arki/expr/latex';
import { orThrow } from '@arki/failure';

toLatex(orThrow(parse('sqrt(x)/2 + |x|'))); // '\\frac{\\sqrt{x}}{2} + \\left|x\\right|'
```

`\frac` for `/`, `^{}`, `\sqrt[n]{}`, `\sin`-style commands, `\pi`, `n!`, `n\%`, `\cdot` for an explicit `*` and juxtaposition for an implicit one. Host functions use their language `latex` command, otherwise `\operatorname{name}`.
