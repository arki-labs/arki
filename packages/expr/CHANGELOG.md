# @arki/expr

## Unreleased

- **Breaking (AST):** a new node kind, `percent` (`PercentNode`). Postfix `n%` is the spreadsheet percent, `n / 100` in every domain (`200*20%` = 40, `200-20%` = 199.8). It binds tighter than `^`; `!` and `%` apply left to right. It prints as `20%`, LaTeX `20\%`, and round-trips through `fromJSON`. A consumer's exhaustive `switch` on `node.kind` needs a `percent` case.
- `Syntax` takes two optional input marks: `times: 'x'` (an `x` or `X` that starts a word is `*`) and `divide: ':'`. `defineSyntax` and `parseSyntax` accept them; the presets do not change; `print` still writes `*` and `/`.
- `toLatex` puts a signed operand after `+`, `-`, `\cdot` or another sign in parentheses: `x + -1` is `x + \left(-1\right)`, `--x` is `-\left(-x\right)`.

Complex domain (RFC `2026-10-14-arki-expr` §21 step 4).

- `@arki/expr/complex`: `compile`, `compileEquation`, `evaluate` on `@arki/math/complex`'s `Complex`. Float64, never exact (`f.detailed()` reports `exact: false`). Principal branches (`sqrt(-4) = 2i`, `ln(-1) = πi`, `i^i = e^(-π/2)`); on the real axis every function returns the float domain's value wherever float has one. `i` is a constant (a variable `i` is `name-conflict` in this domain only). `cbrt nthRoot sign ceil floor round fix mod factorial gamma` are `not-in-domain`. `angle: 'deg'` takes and returns real angles only. Scope values: `Complex`, finite numbers, or `{ re, im }`.
- The shared exact-domain compiler takes an `approximate` domain flag; its `not-in-domain` message for a missing function no longer says "no exact result". The float domain builds its angle-free table on first use, so a bundle that imports only the trigonometry table leaves it out.
- `size-limit` entries for the complex domain; a Complex-against-float property test on `+ - * / ^int` trees.

Decimal and Rational domains (RFC `2026-10-14-arki-expr` §21 step 3).

- `@arki/expr/decimal`: `compile`, `compileEquation`, `evaluate` on `Decimal`. `+ - *` and integer powers exact; `/` exact when it terminates, else rounded to `{ scale, rounding }` (default scale 20, rounding `'unnecessary'` → `RoundingNecessaryError`); `sqrt cbrt nthRoot exp ln log log10 log2`, non-integer powers, `pi`, `e` correctly rounded at `scale` through `@arki/math/decimal-math`; trigonometry and `i` are `not-in-domain` at compile. `f.detailed(scope)` returns `{ value, exact }`.
- `@arki/expr/rational`: the same verbs on `Rational`. Never rounds; roots and rational exponents only when the result is rational (`8^(2/3)` is 4), else `RoundingNecessaryError`; `exp`, logarithms, trigonometry, `pi`, `e`, `i` are `not-in-domain`.
- Both: literals read from their text, constant folding at compile, exact `factorial mod floor ceil round fix sign abs`, a `digits` budget (default 1 000) on literals and on estimated power and factorial results (`9^9^9`, `10000!` refused before any bigint work), and `{ signal }` checked before each operation on a value above 100 digits.
- `size-limit` entries for both domains; decimal benchmark cases against mathjs on BigNumber; domain-equivalence property tests (Decimal vs Rational, float's oracle pinned to the Rational domain).

Also unreleased: float domain and LaTeX (RFC `2026-10-14-arki-expr` §21 step 2).

- `@arki/expr/float`: `compile`, `compileEquation`, `evaluate`. Closure trees specialised per operator and arity; a checked tree for `f()` / `f.at()` that throws typed `@arki/math` errors, and a lazily built IEEE tree for `f.sample()` where `NaN` marks a gap. Degree mode, split-letter name resolution with `f.readings`, `split-after-division` warnings, static `steps` budget, `signal` checks in `sample`.
- `@arki/expr/latex`: `toLatex`.
- `Language` carries its function and constant names as type parameters, so `compile` requires host implementations by type. Function definitions take an optional `cost` (default 1) for the steps budget.
- `size-limit` budgets in `test`; benchmark suite against mathjs (pruned) and expr-eval.

## 0.2.0

### Minor Changes

- 7ff0535: Spreadsheet percent and calculator operator marks.

  - New AST node kind `percent` (`PercentNode`): postfix `n%` is `n / 100` in every domain (`200*20%` = 40, `200-20%` = 199.8, `50%*50%` = 0.25). It binds tighter than `^`; `!` and `%` apply left to right (`5!%` = 1.2, `20%%` = 0.002). Prints as `20%`, LaTeX `20\%`, round-trips through `fromJSON`. Breaking: the `Node` union grows, so a consumer's exhaustive `switch` on `node.kind` needs a `percent` case. The AST version becomes 2 (see `expr-excel`); stored version-1 trees read back unchanged.
  - `Syntax` takes optional input marks `times: 'x'` (an `x` or `X` that starts a word is `*`: `19.99x3`, `2xsqrt(9)`, while `exp` and `max` stay names) and `divide: ':'` (`10:4`). `defineSyntax` and `parseSyntax` accept them; `canonical` and `decimalComma` do not change; `print` still stores `*` and `/`.

  Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md`. no demo impact: no demo parses `%` or uses the operator marks.

- c92cdaa: An `excel` language with 194 of Excel's functions (Excel phase 1): language rules, bound languages, Excel error values, per-call step costs, and AST version 2.

  Functions, by Excel category (tables in `src/excel/<category>/names.ts`): math & trigonometry (60), statistical (68), financial (22), engineering (15) and compatibility (29 old names on their modern twins). Float implements all 194; Decimal the 97 with an exact or correctly rounded value; Rational the 64 with an exact value. Elsewhere a function is `not-in-domain` (law 7); `excelDomains(name)` routes a formula.

  Breaking changes (minor, 0.x):

  - AST version 2 (see below).
  - `LanguageDefinition`'s third type parameter is now the base language, and `BoundLanguage` gains two optional type parameters (below).
  - `FunctionSpec` and `ConstantSpec` gain `name`; `FunctionSpec` also gains `extraCost`. Breaking for code that compares a whole spec.
  - Domain built-ins serve only names the language registers (below).

  Details:

  - AST version 2 (founder decision 2026-12-04): the `percent` node changed the shape, so `parse` and `fromJSON` now write `version: 2`. `fromJSON` still reads version-1 trees unchanged (they cannot hold a `percent` node) and returns them as version 2. Breaking for code that builds an `Expr` by hand or reads `version === 1`.
  - `defineLanguage` takes `rules`: `case: 'insensitive'` (ASCII fold; the tree and `print` keep the registered spelling, so `sum(1)` stores as `SUM(1)`), `dottedNames` (`NORM.DIST`), `power: 'left'` (`2^3^2` = 64), `negation: 'before-power'` (`-2^2` = 4) and `variablesShadowFunctions` (`PV(rate, 12, -100) * rate`). `scientific` keeps every default and does not change. Types `LanguageRules` and `BoundLanguage`.
  - `FunctionSpec` and `ConstantSpec` gain `name`. Breaking for code that compares a whole spec.
  - Domain built-ins and constants serve only names the language registers: in a language that does not extend `scientific`, `e` is a plain name. Breaking for such a language that relied on `pi`, `e` or `sin` without registering them.
  - Exact domains: a library function may be `variadic` and sees the rounding context. A function a bound table leaves out is `not-in-domain` (law 7, no float fallback).
  - A language built with `extends` from a bound language stays bound to that domain and keeps its functions, constants and power rule; only the names it adds need code (`options.functions`, required by the types). `LanguageDefinition`'s third type parameter is now the base language. `BoundLanguage` gains two optional type parameters, the names its table carries.
  - `f.sample` on an Excel formula marks every point where Excel shows an error value (an `ExcelError`, or any error `excelError` maps) as a gap (`NaN`). `f.at`, `f()` and `evaluate` report the error as before.
  - `excelDomains(name)` in `@arki/expr/excel`: the domains that implement an Excel function, read from the bound tables, so an app routes a formula to a domain that has it (law 7, no silent fallback). It loads every domain's table.
  - An empty argument (`f(1,,2)`) is still an error, now with the hint to write a value such as 0.
  - `parseSyntax` checks through a Standard Schema (A-39) and is exported from `@arki/expr`, as documented.
  - New entries `@arki/expr/excel` (names, `excelError`, `ExcelError` with code `ARKI_EXPR_E001`, `excelDomains`), `@arki/expr/excel/float`, `/excel/decimal` and `/excel/rational` (the language bound to that domain: `evaluate(text, { language: excel })` needs no `functions` option). `TRUE`, `FALSE` and Excel's operator rules (`-2^2` = 4, `2^3^2` = 64, `0^0` is #NUM!) hold in all of them.
  - New optional `extraCost(args)` on a function definition (`defineLanguage`): steps a call counts on top of `cost`, read from its argument nodes at compile. A non-negative integer; anything else throws `InvalidArgumentError` (a bug in the definition). An argument that is not a literal counts its worst case.
  - Math & trigonometry: Excel's rounding family (ROUND, MROUND, CEILING.MATH, FLOOR.MATH, ...) exact in Decimal and Rational; POWER, SQRT, EXP, LN, LOG, PI, SQRTPI, DEGREES and RADIANS correctly rounded in Decimal; COMBINA with number < chosen is #NUM!, and the reciprocal trigonometry takes |x| < 2^27, as Microsoft documents.
  - Statistical: descriptive statistics (AVERAGE, MEDIAN, VAR.S, STDEV.S, SKEW, KURT, GEOMEAN, ...), the normal, t, chi-squared, F, exponential, gamma, beta, lognormal, Weibull, binomial, Poisson, hypergeometric and negative binomial distributions with their inverses, confidence intervals, GAMMA, GAMMALN, FISHER, PERMUT and PERMUTATIONA, on the new `@arki/math` distributions. The arithmetic ones are exact in Decimal and Rational. PERMUT(0, 0) is #NUM!, as in Excel. CHISQ.INV.RT loses accuracy below p ≈ 1e-8 (no inverse survival function in `@arki/math`).
  - Financial: one time-value-of-money equation on Excel's sign rule runs through PV, FV, PMT, NPER, IPMT, PPMT, CUMIPMT, CUMPRINC and RATE; NPV, EFFECT, NOMINAL, PDURATION, RRI, SLN, SYD, DB, DDB, VDB, ISPMT, DOLLARDE, DOLLARFR. RATE runs Newton from the guess, then a bracketed bisection: where Excel's 20 Newton steps show #NUM! but a rate exists, it returns that rate (a documented difference). VDB has no period cap: it counts one step per period against `steps` (`extraCost`); with neither `life` nor `end_period` a literal, no budget holds it and `compile` throws `ExprLimitError`.
  - Engineering: BESSELI/J/K/Y (true values; Excel's are accurate to about 1e-7), order above 100 000 is #NUM!, and the order counts against `steps` (`extraCost`); ERF, ERFC and their PRECISE forms, DELTA, GESTEP, BITAND, BITOR, BITXOR, BITLSHIFT, BITRSHIFT.
  - Compatibility: 29 Excel 2007 names (NORMDIST, CHIDIST, STDEV, ...) on their modern twins; errors name the function the user typed.
  - Bundle budgets: the root grows from 7.6 kB to 8.05 kB (language rules, case folding, the power and sign rules, the syntax schema, the shared table of an extended bound language, `extraCost`); each domain entry grows by the same core bytes plus the binding lookup; latex 3.35 kB. New Excel rows: names-only 3.6 kB; root + float + excel/float 39.9 kB; Decimal 21.55 kB glue, 34.35 kB full; Rational 17.75 kB glue, 26.6 kB full.
  - Benchmarks: Excel groups against fast-formula-parser, hot-formula-parser and formula.js.

  Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md`. Docs: README (Public imports, Failure behaviour, Limits, the Excel section), docs/agent-guide.md, llms.txt, AGENTS.md. no demo impact: no demo uses language rules or the Excel entries.

- 73f1d3d: Array constants as function inputs, and 41 Excel functions that take them: `{1,2,3}` (a row), `{1;2;3}` (a column), `{1,2;3,4}` (two rows). An array is never a result: no spill. Ranges (`A1:B2`) still do not parse.

  Breaking changes (minor, 0.x):

  - AST version 3 (below). With `expr-excel` and the percent changeset, this release takes stored trees from version 1 to 3; `fromJSON` reads all three.
  - The `Node` union gains `array`, so an exhaustive `switch` on `node.kind` needs an `array` case.
  - `LanguageRules` gains `arrayConstants` and `FunctionSpec` gains `arrayArguments`. Breaking for code that compares a whole `rules` object or spec.
  - `ParseErrorCode` gains `misplaced-array`. An exhaustive `switch` on the code needs a case.

  Details:

  - New language rule `arrayConstants` (default `false`; `scientific` does not change; the `excel` language turns it on). Values are numbers, signed numbers and constants of the language (`TRUE`, `FALSE`); Excel's rejections hold: no nested arrays, formulas, names, `%`, parentheses, empty values or rows of unequal length. Rows always split on `;`; values split on `,`, or on `.` when the syntax writes decimals with `,` (Excel's decimal-comma locales), so `{1,5.2}` there is 1.5 and 2.
  - New AST node kind `array` (`ArrayNode`, `rows` of `ArrayElement`). The AST version becomes 3: `parse` and `fromJSON` write 3; `fromJSON` still reads version-1 and version-2 trees unchanged and returns them as version 3. `print` writes `{1,2;3,4}` (no spaces, as Excel), `toLatex` a `bmatrix`, `names` reports the constants inside.
  - New optional `arrayArguments` on a function definition: zero-based positions (`[0]`) or `{ from }`. Its implementation is `{ arrays: (...args) => value }` (`ArrayFunction<T>`; exact-domain library tables use `Builtin.arrays`; float host functions are typed `FloatImplementation`) and receives each array constant as an `ArrayArgument<T>`: `rows`, `columns`, row-major `values` in the domain's own number type (float, Decimal or Rational), and `logical`, one entry per value, `true` where the value was written `TRUE` or `FALSE`, so a function can follow Excel and skip, reject or count logicals inside arrays. A scalar in that position arrives as a plain value; code that turns it into a 1×1 `ArrayArgument` sets `logical: [false]`. An implementation that does not match its definition throws `InvalidArgumentError` at compile (a bug in the tables).
  - An array anywhere else (under an operator, as a scalar argument, as the whole formula) is the `ParseError` code `misplaced-array` at compile (`evaluate` returns it as the cause of `expr.invalid_text`); `excelError` maps it to `#VALUE!`. Each array and each of its values counts one step against the `steps` budget, and one node against the parse budget.
  - The array code loads only with the `excel` language: importing it installs the array reader, printer and compile support. A language with the rule, parsed while the excel language was never imported, throws `InvalidArgumentError` ("Array constants need the excel language"). `fromJSON` reads a stored version-3 array tree when its language has the rule and the excel support is loaded; elsewhere such a tree is a returned `expr.invalid_text` failure.
  - New public names: `arrayConstants` (rule), `'array'` (node kind), `ArrayNode`, `ArrayElement`, `ArrayArgument<T>`, `ArrayFunction<T>` (root), `FloatImplementation` (`@arki/expr/float`), `arrayArguments` (definition field), `Builtin.arrays`, `misplaced-array` (parse error code).
  - 41 new Excel functions, checked against Microsoft's documented examples (Excel now has 235 in float, 128 in Decimal, 91 in Rational):
    - Math & trigonometry: SUMPRODUCT, SUMX2MY2, SUMX2PY2, SUMXMY2, MDETERM (all domains; exact in Decimal and Rational), SERIESSUM (float). MDETERM takes at most 73 rows (more is `#VALUE!`) and counts n³ steps.
    - Financial: IRR and MIRR (float; MIRR also in Decimal, its root rounded to the caller's scale like RRI), FVSCHEDULE (all domains). IRR returns the rate where Excel's 20 steps give up but a rate exists, like RATE; MIRR with a rate of −100 % is `#DIV/0!`.
    - Statistical (24): PERCENTILE.INC/.EXC, QUARTILE.INC/.EXC, PERCENTRANK.INC/.EXC, LARGE, SMALL, TRIMMEAN, PROB, CORREL, PEARSON, RSQ, SLOPE, INTERCEPT, STEYX, COVARIANCE.P/.S, FORECAST, FORECAST.LINEAR, T.TEST, F.TEST, CHISQ.TEST, Z.TEST. Rational has the exact ones; Decimal has those plus CORREL, PEARSON and STEYX, rounding their square root once; the tests (T, F, chi-squared, Z) are float only.
    - Compatibility (8 old names): PERCENTILE, QUARTILE, PERCENTRANK, COVAR, TTEST, FTEST, CHITEST, ZTEST.
    - Every list function (`number1, [number2], …`, 37 names) takes an array constant in each value position, so `SUM({1,2,3})` is `SUM(1,2,3)`: SUM, PRODUCT, SUMSQ, GCD, LCM, MULTINOMIAL; AVERAGE(A), MEDIAN, MAX(A), MIN(A), MODE.SNGL, COUNT(A), VAR.S/.P, VARA, VARPA, STDEV.S/.P, STDEVA, STDEVPA, AVEDEV, DEVSQ, GEOMEAN, HARMEAN, SKEW, SKEW.P, KURT; NPV's values; STDEV, STDEVP, VAR, VARP, MODE. Each keeps its domains (78 functions take arrays: 65 in Decimal, 53 in Rational). Inside arrays the plain ones skip TRUE and FALSE, the A variants count them as 1 and 0 (COUNTA counts them), GCD, LCM and MULTINOMIAL are `#VALUE!`; no number left is the function's own error (AVERAGE `#DIV/0!`, MEDIAN `#NUM!`, MODE `#N/A`) or 0 (SUM, COUNT, MAX, MIN, PRODUCT).
    - TRUE and FALSE inside an array follow Excel per function: SUMPRODUCT counts them as 0; the SUMX family and paired statistics drop the pair; the other statistics, IRR and MIRR skip them; MDETERM, SERIESSUM and FVSCHEDULE are `#VALUE!`. A `TRUE` typed outside braces still counts as 1.
    - Choices where Microsoft documents nothing: PROB with lower > upper is 0; TRIMMEAN with percent 1 keeps the middle value of an odd count, `#NUM!` for an even one; PERCENTRANK.EXC of a single value is 0.5; Z.TEST with sigma ≤ 0 is `#NUM!`; CHISQ.TEST with a negative value is `#NUM!`.
  - Bundle sizes (gzip; before = 7550821c, after = this release): apps that do not use Excel pay ~100 to 200 B for the array hook and its error: root 8042 → 8144 B, root + float 14 816 → 14 978 B, latex 3326 → 3413 B, Decimal, Rational and Complex glue +186 to +195 B. Excel rows grow with the array support and the 41 functions: names-only 3.3 → 11.6 kB (it now pulls the parser), root + float + excel/float 38.0 → 47.9 kB, Decimal 20.4 → 28.3 kB glue and 32.7 → 40.5 kB full, Rational 16.8 → 23.9 kB glue and 25.3 → 32.3 kB full.
  - Benchmarks: two Excel array groups. SUMPRODUCT, SUMX2MY2 and CORREL ranked against fast-formula-parser; PERCENTILE.INC, QUARTILE.INC, LARGE, SLOPE and IRR as a scenario beside HyperFormula, since no formula-text rival reads them.

  Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md` (section "Array constants"). Docs: README (Excel section, Array constants, Limits), docs/agent-guide.md (task "Pass an array to an Excel function"), llms.txt, AGENTS.md laws 14 and 15. no demo impact: no demo uses array constants.

### Patch Changes

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- Updated dependencies [4864038]
- Updated dependencies [1d9b3af]
  - @arki/math@0.3.0
  - @arki/failure@0.4.3
  - @arki/schema@0.3.4

## 0.1.1

### Patch Changes

- 4f24c6d: Each package README now records what it instruments, including why these packages need no spans.
- 4f24c6d: Declares the engines it supports and documents them in the README.
- Updated dependencies [4f24c6d]
- Updated dependencies [4f24c6d]
  - @arki/math@0.2.1
  - @arki/failure@0.4.0
  - @arki/schema@0.3.1

## 0.1.0

### Minor Changes

- a1b64e6: Parsers of outside values return, builders throw. `evaluate(text)` in every domain returns `InvalidExpression` (`expr.invalid_text`), `ExpressionOverBudget` (`expr.over_budget`) or `NoValue` (`expr.no_value`, for example `0^i`) with the thrown error as `cause`, instead of throwing; the list is `EVALUATE_FAILURES`. `syntaxFor` returns `InvalidLocale` (`expr.invalid_locale`) for a rejected tag and reads the decimal mark with `format`, so Hermes without `formatToParts` no longer throws. New `parseSyntax` returns `InvalidSyntax` (`expr.invalid_syntax`) for stored settings; `defineSyntax` stays the throwing builder. `@arki/failure` is a new runtime dependency. `parse`, `parseEquation` and `fromJSON` also return `InvalidExpression` or `ExpressionOverBudget` (the list is `PARSE_FAILURES`; the `ParseError` or `ExprLimitError`, with the span for the caret, is the `cause`) instead of throwing, so `compile(parse(text))` needs the failure handled first. `compile`, `compileEquation` and compiled functions take trees code built and keep throwing. `fromJSON` now throws `InvalidArgumentError`, not `ParseError`, for a language `defineLanguage` did not build. See `docs/upgrades/0.0.2-to-0.1.0.md`.

### Patch Changes

- e132ad3: Hand-written object guards now come from `@arki/schema` (`is(value, recordSchema)` or `plainObjectSchema`), per A-39. Replaced: the `isRecord`/`isPlainObject`/`isObject` helpers in `dot`, `cli`, `http`, `expr`, `lock`, `mail`, `embeddings` (its internal `isRecord`, not a public export), `testing` and `payments`, plus inline `typeof x === 'object' && x !== null` checks on unknown values. Behaviour is the same, except that the inline checks and `lock`'s guard no longer let arrays through. `@arki/expr` and `@arki/lock` now depend on `@arki/schema`.
- Updated dependencies [d2faf8f]
- Updated dependencies [f9ecefb]
- Updated dependencies [e6b9330]
- Updated dependencies [a1b64e6]
  - @arki/math@0.2.0
  - @arki/failure@0.3.0
  - @arki/schema@0.3.0

## 0.0.2

### Patch Changes

- 7922fb5: Docs standard: README reordered with install, quick start, limits and failure behaviour; `AGENTS.md`, `llms.txt` and `docs/agent-guide.md` added; doc examples compile under `test:docs`.

  no demo impact: documentation and doc-example changes only, runtime behaviour unchanged

- b6d2b8a: Initial public release of `@arki/expr` (safe formula parsing, printing and evaluation in float, decimal, rational and complex domains, with LaTeX output) and `@arki/cas` (bounded computer algebra on expr: exact polynomials and rational functions with π and e as symbols, `simplify`, `derivative` with a rule-by-rule `derivation`, `factor` over ℚ and closed-form roots).
- @arki/math@0.1.0

## 0.0.1

Core (RFC `2026-10-14-arki-expr` §21 step 1). Not published yet.

- Hand-written single-pass lexer: number literals (`.5`, `1e-7`, `2e+1`), Greek names, the aliases `× · ÷ − π √`, and decimal-comma syntax.
- Recursive-descent parser with the precedence and implicit-multiplication rules of RFC §4.2–4.3, absolute-value bars, `√`, postfix `!`, warnings for `1/2x` and `2^3x` readings.
- AST version 1 with spans, `walk`, `children`, `names`; `print` in `canonical` and `display` styles; `fromJSON` with full validation.
- `defineLanguage` and the built-in `scientific` language; `canonical` and `decimalComma` syntax presets, `defineSyntax`, `syntaxFor`.
- `ParseError` and `ExprLimitError`; length, token, depth and node budgets.
