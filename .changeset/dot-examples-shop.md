---
'@arki/dot': patch
---

`llms.txt` points to `examples/shop/`, a small shop built with Dot that lives in the repo. The example is not in the npm package. The package's `typecheck` and `lint` now cover it, against the live `src`, so it cannot stop compiling and its `@ts-expect-error` refusals cannot start compiling unnoticed. No code changed.

no docs impact: `llms.txt` updated in this change.
no demo impact: the demos do not use the example.
