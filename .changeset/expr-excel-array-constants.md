---
'@arki/expr': minor
---

Array constants as function inputs, and 41 Excel functions that take them: `{1,2,3}` (a row), `{1;2;3}` (a column), `{1,2;3,4}` (two rows). An array is never a result: no spill. Ranges (`A1:B2`) still do not parse.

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
  - TRUE and FALSE inside an array follow Excel per function: SUMPRODUCT counts them as 0; the SUMX family and paired statistics drop the pair; the other statistics, IRR and MIRR skip them; MDETERM, SERIESSUM and FVSCHEDULE are `#VALUE!`. A `TRUE` typed outside braces still counts as 1.
  - Choices where Microsoft documents nothing: PROB with lower > upper is 0; TRIMMEAN with percent 1 keeps the middle value of an odd count, `#NUM!` for an even one; PERCENTRANK.EXC of a single value is 0.5; Z.TEST with sigma ≤ 0 is `#NUM!`; CHISQ.TEST with a negative value is `#NUM!`.
- Bundle sizes (gzip; before = 7550821c, after = this release): apps that do not use Excel pay ~100 to 200 B for the array hook and its error: root 8042 → 8144 B, root + float 14 816 → 14 978 B, latex 3326 → 3413 B, Decimal, Rational and Complex glue +186 to +195 B. Excel rows grow with the array support and the 41 functions: names-only 3.3 → 11.6 kB (it now pulls the parser), root + float + excel/float 38.0 → 47.9 kB, Decimal 20.4 → 28.3 kB glue and 32.7 → 40.5 kB full, Rational 16.8 → 23.9 kB glue and 25.3 → 32.3 kB full.
- Benchmarks: two Excel array groups. SUMPRODUCT, SUMX2MY2 and CORREL ranked against fast-formula-parser; PERCENTILE.INC, QUARTILE.INC, LARGE, SLOPE and IRR as a scenario beside HyperFormula, since no formula-text rival reads them.

Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md` (section "Array constants"). Docs: README (Excel section, Array constants, Limits), docs/agent-guide.md (task "Pass an array to an Excel function"), llms.txt, AGENTS.md laws 14 and 15. no demo impact: no demo uses array constants.
