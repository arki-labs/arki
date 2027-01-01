# @arki/expr agent guide

Read `llms.txt` first for the map. When this guide and `AGENTS.md` disagree, `AGENTS.md` wins.

## The model

1. `parse(text)` returns a typed AST with source spans, or a failure (`InvalidExpression`, `ExpressionOverBudget`). It never evaluates.
2. `print(ast)` returns the canonical text. Store that, not the user's text.
3. A domain entry (`float`, `decimal`, `rational`, `complex`) compiles an AST into a function. Each domain picks the value type.
4. The language decides which names exist. Anything else is `unknown-name` or `not-a-function`.
5. Every input is bounded. Text over a budget returns `ExpressionOverBudget`; a compile over a budget throws `ExprLimitError`.
6. The `excel` language reads Excel formulas. `@arki/expr/excel` has its names only; `@arki/expr/excel/float`, `/decimal` and `/rational` export `excel` bound to that domain's functions.

## Task map

### Evaluate what a user typed

1. Parse with `parse(text, { variables })`. Pass the variable names so `x(y+1)` reads as a product.
2. Compile with the domain you need: `float` for plots, `decimal` for money-like numbers, `rational` for exact fractions.
3. Call the function with a scope. Check `isFailure(result)` after `parse`; `result.cause` is the `ParseError` with the span. `compile` throws only for bugs; let math errors reach the boundary.

```ts
import { parse } from '@arki/expr';
import { compile } from '@arki/expr/decimal';
import { orThrow } from '@arki/failure';

const total = compile(orThrow(parse('base * (1 + rate)')), {
  variables: ['base', 'rate'],
  scale: 2,
  rounding: 'halfEven',
});
total({ base: '19.99', rate: '0.19' }).toString(); // '23.7881'
```

### Evaluate an Excel formula

1. Pick the domain: import `excel` from `@arki/expr/excel/decimal` for money, `/float` for statistics and engineering.
2. Call `evaluate(text, { language: excel })` from the same domain's entry. Decimal needs a `rounding` mode for any step that rounds.
3. A failure has `excelError(result)`: the value Excel shows (`'#NUM!'`, `'#DIV/0!'`, `'#NAME?'`), or `undefined` for a failure Excel has no value for.
4. To route by function, read `names(tree).functions` and ask `excelDomains(name)`; evaluate in a domain that has every name. Tell the user when the answer is float.

```ts
import { evaluate } from '@arki/expr/decimal';
import { excelError } from '@arki/expr/excel';
import { excel } from '@arki/expr/excel/decimal';
import { isFailure } from '@arki/failure';

const result = evaluate('ROUND(PMT(0.05/12, 360, 200000), 2)', { language: excel, rounding: 'halfEven' });
const shown = isFailure(result) ? excelError(result) : result.toString(); // '-1073.64'
```

### Pass an array to an Excel function

1. Write an array constant: `{1,2,3}` is a row, `{1;2;3}` a column, `{1,2;3,4}` two rows. With the `decimalComma` syntax, `.` separates the values: `{1,5.2,5}`.
2. Use it only where the function takes an array (`excel.functionSpec(name)?.arrayArguments` lists the positions). Anywhere else `evaluate` returns `misplaced-array` (`#VALUE!`); `parse` alone accepts it, since the check needs the domain's functions.
3. For a host function, list `arrayArguments` in its `defineLanguage` definition and pass `{ arrays: (...args) => value }`. An array argument arrives as an `ArrayArgument` (`rows`, `columns`, `values`, `logical`); a scalar as a plain value.

```ts
import type { ArrayArgument, ArrayFunction } from '@arki/expr';
import { defineLanguage } from '@arki/expr';
import { excel } from '@arki/expr/excel/float';
import { evaluate } from '@arki/expr/float';

const count = (arg: number | ArrayArgument<number>) => (typeof arg === 'number' ? 1 : arg.values.length);
const CELLS: ArrayFunction<number> = { arrays: (...args) => args.map(count).reduce((sum, cells) => sum + cells, 0) };
const language = defineLanguage({ extends: excel, functions: { CELLS: { arity: 1, arrayArguments: [0] } } });
evaluate('CELLS({1,2;3,4}) + SUMPRODUCT({1,2}, {3,4})', { language, functions: { CELLS } }); // 15
```

### Read calculator input

1. Build the syntax once: `defineSyntax({ decimal: '.', separator: ',', times: 'x', divide: ':' })`. Load a stored one with `parseSyntax`.
2. Pass it to `parse` or `evaluate`. `19.99x3`, `10:4` and `200*20%` read as `*`, `/` and percent.
3. Store `print(tree)`: it writes `*` and `/`, so the stored text needs no syntax.

### Store and reload a formula

1. Save `print(ast)` of a parsed tree, or the JSON of the AST.
2. Reload with `parse` or `fromJSON`. Both enforce the budgets and return a failure for a bad value.

### Show a formula

1. Call `print(ast, { style: 'display' })` for plain text.
2. Call `toLatex(ast)` from `@arki/expr/latex` for LaTeX.

### Plot a formula

1. Compile in `float` with `variables: ['x']`.
2. Fill a `Float64Array` with `f.sample(xs, out)`. `NaN` marks a gap.

## Rules that bite

- `n%` is `n / 100` (spreadsheet rule), always on: `200-20%` is 199.8, not 180. It binds tighter than `^`, so `1/3%` is `1/(3%)`, which is 100/3; write `(1/3)%` for the other reading.
- With `times: 'x'`, an `x` that starts a word is `*` and never a variable. An `x` inside a word stays (`exp`, `max`). Without the mark, `2x3` is `2 * x3`.
- `1/2x` parses as `(1/2)x` and adds a warning. Print it back and show the hint.
- `parse` needs `variables` to read `x(y+1)` as a product.
- Decimal division that does not terminate throws until you pass a rounding mode.
- `sin` and `i` do not exist in the Decimal and Rational domains.
- `cbrt` and `nthRoot` do not exist in the Complex domain.
- In `excel`, `-2^2` is 4 and `2^3^2` is 64. For the maths reading use `defineLanguage({ extends: excel, rules: { power: 'right', negation: 'after-power' } })`; it keeps the Excel functions.
- An Excel function with no exact value (`NORM.S.DIST`, `SIN`, `RATE`) is `not-in-domain` in Decimal and Rational. Never fall back to float silently.
- `VDB` counts one step per period. With neither `life` nor `end_period` a literal, `compile` throws `ExprLimitError`.
- `excelDomains` loads every domain's Excel table. Import it only where formulas are routed.
- Array constants are inputs only: no spill, no ranges (`A1:B2` does not parse). `{1,2}+1` is `misplaced-array`.
- TRUE and FALSE inside an array follow each function's Excel rule: SUMPRODUCT counts 0, SUM and the statistics skip them, the A variants (AVERAGEA, MAXA, …) count TRUE as 1, GCD and MDETERM are `#VALUE!`. A host function reads `logical[i]` to choose.
- A stored tree with an array is AST version 3; `fromJSON` reads it only for a language with `arrayConstants` (such as `excel`).
- A language you define with `arrayConstants: true` needs the excel language imported; else `parse` throws "Array constants need the excel language". Extend `excel` instead.

## Errors

| Error                                                                | Meaning                                | What to do                                       |
| -------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------ |
| `InvalidExpression` returned (`cause.code`: `unexpected-token`, ...) | The text is not an expression          | Show the user `cause.span` and `cause.expected`  |
| `misplaced-array` cause (`compile` throws, `evaluate` returns)       | An array where no array is taken       | Show `excelError(result)` (`#VALUE!`)            |
| `ExpressionOverBudget` returned, or `ExprLimitError` thrown          | An input went over a budget            | Reject the input, or raise the budget on purpose |
| `DivisionByZeroError`, `InvalidArgumentError`, `NumericRangeError`   | The value has no result                | Show a message; do not retry                     |
| `RoundingNecessaryError`                                             | A Decimal or Rational step would round | Pass a `rounding` mode, or accept the throw      |
| `ExcelError` (`ARKI_EXPR_E001`), or any error `excelError` maps      | Excel shows an error value in the cell | Show `excelError(result)`; do not retry          |
| `ExprTypeError` (`ARKI_EXPR_E002`), a `TypeError`                   | `parse` got a text that is not a string | A bug: pass a string; do not catch it           |

Codes the package throws are in `EXPR_ERROR_CODES`. Match on `error.code`, never on the message.

## Verify

```sh
bun run test:docs
bun run typecheck
bun run test
```
