# Publish benchmarks in your README

This page shows how `arki-bench` writes a benchmark table into a README from a saved result. The marked block below is rewritten by the tool; do not edit it by hand.

## Mark the place

Put two markers in your README where the section goes:

```md
<!-- bench:start -->

## Benchmarks

What the portable core adds to a browser bundle (minified, then compressed file by file), next to the timing libraries people reach for. Timing itself is mitata: `@arki/bench` calls its `measure`, so per-operation overhead is the same.

Measured on Node 26.11.1 (Darwin 27.2.0 arm64, Apple M2 Max (12 cores)) · @arki/bench 0.2.1 (mitata 1.0.34) · publish, seed 1592639052 · commit 83f5e3a4c7 · 2026-11-23.

Versions: @arki/bench 0.2.1 · mitata 1.0.34 · tinybench 6.2.1.

### Define, run and render a suite

Rows marked _different contract_ do other work: they are measured and shown, never ranked.

| Library              | Version | JS+CSS gzip |  brotli |     raw | Budget (gzip) | vs @arki/bench/core                                 |
| -------------------- | ------- | ----------: | ------: | ------: | ------------- | --------------------------------------------------- |
| **@arki/bench/core** | 0.2.1   |     19.4 kB | 17.4 kB | 56.5 kB | 21 kB         | baseline                                            |
| mitata (bench, run)  | 1.0.34  |       13 kB | 11.7 kB | 41.6 kB | —             | different contract: timing and console output only  |
| tinybench (Bench)    | 6.2.1   |     6.42 kB | 5.77 kB | 20.5 kB | —             | different contract: timing and a results table only |

**Notes**

- The rivals are timing libraries only. They have no contract check, no bootstrap intervals, no verdicts and no README rendering, so they are shown but not ranked.

**Provenance**

- command: `arki-bench run --profile publish`
- profile: publish
- packages: @arki/bench 0.2.1, @arki/bench 0.2.1, mitata 1.0.34, tinybench 6.2.1
- machine: Darwin 27.2.0 arm64, Apple M2 Max (12 cores), 96 GB RAM
- source commit: 83f5e3a4c7323d0d7bb8ab55ffcf4f28bbbf29f7

provenance: 83f5e3a4c7323d0d7bb8ab55ffcf4f28bbbf29f7

Reproduce: `bunx arki-bench run --profile publish` in the package directory.

<!-- bench:meta {"schema":1,"suite":"@arki/bench","specHash":"aaaf231c94631308","profile":"publish","date":"2026-11-23T10:37:51.831Z","harness":"0.2.1"} -->
<!-- bench:end -->
```

Then:

```sh
arki-bench --profile publish --write-readme
```

The section has the heading, your intro, one line of environment (runtime, OS, CPU, harness version, processes × blocks, seed, commit, date), the competitor versions, one table per group with the contract sentence, your notes, a reproduce line, and a meta line:

```md
| Library         | Version | Time / op | 95% interval | vs @arki/money                          |
| --------------- | ------- | --------: | ------------ | --------------------------------------- |
| **@arki/money** | 1.2.0   |    412 ns | 400–424 ns   | baseline                                |
| dinero.js       | 2.0.0   |   1.32 µs | 1.28–1.36 µs | 3.2× slower [3.0–3.4]                   |
| naive           | —       |     90 ns | 87–93 ns     | different contract: rounds half-up only |

<!-- bench:meta {"schema":1,"suite":"@arki/money","specHash":"…","profile":"publish","date":"…","harness":"0.0.1"} -->
```

- `--write-readme` refuses a result that is not publishable and lists why. `--force` writes it anyway, with a `Not publishable` block under the heading.
- Rendering is deterministic: `arki-bench report .bench/money.json --write README.md` rebuilds the section from a saved result without measuring again.
- `arki-bench check` imports the suites (it measures nothing) and exits 1 when the section is missing or the suite changed since it was generated. Run it in CI.
- The markers must appear exactly once each, start before end. Anything else is an error, never a guess.
- Change the reproduce line with `--reproduce <markdown>`, or drop it with `--reproduce ''`.

