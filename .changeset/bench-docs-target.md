---
'@arki/bench': patch
---

`arki-bench check` and `--write-readme` with no path now use `docs/benchmarks.md` when the package has one, and `README.md` otherwise. You can keep the long generated tables out of your README.
