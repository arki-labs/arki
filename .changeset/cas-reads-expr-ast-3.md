---
'@arki/cas': patch
---

Reads `@arki/expr` AST versions 1 to 3, so it builds and runs again with the current `@arki/expr`. `n%` is `n / 100`: `simplify('200*20%')` is `40`, and the derivative of `x%` is `1 / 100`. An array constant (`{1,2}`, Excel only) throws `CasError` `unsupported-function`. A stored tree with a version above 3 still throws `InvalidArgumentError`.
