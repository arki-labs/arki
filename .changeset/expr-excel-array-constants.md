---
'@arki/expr': minor
---

Array constants as function inputs (Excel phase 1, S8a core): `{1,2,3}` (a row), `{1;2;3}` (a column), `{1,2;3,4}` (two rows). An array is never a result: no spill.

- New language rule `arrayConstants` (default `false`; `scientific` does not change; the `excel` language turns it on). Values are numbers, signed numbers and constants of the language (`TRUE`, `FALSE`); Excel's rejections hold: no nested arrays, formulas, names, `%`, parentheses, empty values or rows of unequal length. Rows always split on `;`; values split on `,`, or on `.` when the syntax writes decimals with `,` (Excel's decimal-comma locales), so `{1,5.2}` there is 1.5 and 2.
- New AST node kind `array` (`ArrayNode`, `rows` of `ArrayElement`). Breaking: the `Node` union grows, so a consumer's exhaustive `switch` on `node.kind` needs an `array` case. The AST version becomes 3: `parse` and `fromJSON` write 3; `fromJSON` still reads version-1 and version-2 trees unchanged and returns them as version 3. `print` writes `{1,2;3,4}` (no spaces, as Excel), `toLatex` a `bmatrix`, `names` reports the constants inside.
- New optional `arrayArguments` on a function definition: zero-based positions (`[0]`) or `{ from }`. Its implementation is `{ arrays: (...args) => value }` (`ArrayFunction<T>`; exact-domain library tables use `Builtin.arrays`) and receives each array constant as an `ArrayArgument<T>` (`rows`, `columns`, row-major `values` in the domain's own number type: float, Decimal or Rational); a scalar in that position arrives as a plain value. An implementation that does not match its definition throws `InvalidArgumentError` at compile (a bug in the tables). `FunctionSpec` gains `arrayArguments` (breaking for code that compares a whole spec).
- An array anywhere else (under an operator, as a scalar argument, as the whole formula) is the new `ParseError` code `misplaced-array` at compile; `excelError` maps it to `#VALUE!`. Each array and each of its values counts one step against the `steps` budget, and one node against the parse budget.
- New public types: `ArrayNode`, `ArrayElement`, `ArrayArgument`, `ArrayFunction` (root), `FloatImplementation` (`@arki/expr/float`).

Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md`. Docs: the README, agent guide and llms.txt sections come with the array functions (S8b). no demo impact: no demo uses array constants.
