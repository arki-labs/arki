---
'@arki/expr': minor
---

The core of an `excel` language: language rules, bound languages, Excel error values, and AST version 2.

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
- New entries `@arki/expr/excel` (names, `excelError`, `ExcelError` with code `ARKI_EXPR_E001`), `@arki/expr/excel/float`, `/excel/decimal` and `/excel/rational` (the language bound to that domain: `evaluate(text, { language: excel })` needs no `functions` option). The function tables are empty in this change; `TRUE`, `FALSE` and Excel's operator rules (`0^0` is #NUM!) work.
- Bundle budgets: the root grows from 7.6 kB to 8.05 kB (language rules, case folding, the power and sign rules, the syntax schema, the shared table of an extended bound language); each domain entry grows by the same core bytes plus the binding lookup; latex 3.35 kB.

Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md`. Docs: README "Public imports"; the full Excel docs come with the function tables. no demo impact: no demo uses language rules or the Excel entries.
