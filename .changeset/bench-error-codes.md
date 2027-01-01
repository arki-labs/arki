---
'@arki/bench': patch
---

Every plain throw now has a stable code in `BENCH_ERROR_CODES` (`ARKI_BENCH_E001` to `E005`). Bad samples and run options throw a `BenchRangeError` (still a `RangeError`), a bad metric value a `BenchTypeError` (still a `TypeError`), and a failed case or internal fault a `BenchError`. Each carries `code` and `remediation`.

no demo impact: dev-time benchmark tool, only error codes were added.
