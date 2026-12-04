---
'@arki/expr': minor
---

An `excel` language with 194 of Excel's functions (Excel phase 1): language rules, bound languages, Excel error values, per-call step costs, and AST version 2.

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
