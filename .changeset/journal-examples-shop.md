---
'@arki/journal': patch
---

`llms.txt` points to `examples/shop/`, a small shop whose orders change only through the journal, which lives in the repo. The example is not in the npm package. The package's `typecheck` and `lint` now cover it, against the live `src`, so it cannot stop compiling unnoticed. No code changed.

no docs impact: `llms.txt` updated in this change.
no demo impact: the demos do not use the example.
