---
'@arki/expr': minor
---

Spreadsheet percent and calculator operator marks.

- New AST node kind `percent` (`PercentNode`): postfix `n%` is `n / 100` in every domain (`200*20%` = 40, `200-20%` = 199.8, `50%*50%` = 0.25). It binds tighter than `^`; `!` and `%` apply left to right (`5!%` = 1.2, `20%%` = 0.002). Prints as `20%`, LaTeX `20\%`, round-trips through `fromJSON`. Breaking: the `Node` union grows, so a consumer's exhaustive `switch` on `node.kind` needs a `percent` case. The AST version becomes 2 (see `expr-excel-core`); stored version-1 trees read back unchanged.
- `Syntax` takes optional input marks `times: 'x'` (an `x` or `X` that starts a word is `*`: `19.99x3`, `2xsqrt(9)`, while `exp` and `max` stay names) and `divide: ':'` (`10:4`). `defineSyntax` and `parseSyntax` accept them; `canonical` and `decimalComma` do not change; `print` still stores `*` and `/`.

Upgrade notes: `packages/expr/docs/upgrades/0.1.1-to-0.2.0.md`. no demo impact: no demo parses `%` or uses the operator marks.
