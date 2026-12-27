# @arki/icons: benchmarks

<!-- bench:start -->
## Benchmarks

Bundle size of the same icons imported from @arki/icons and from popular React icon libraries. The main entry of @arki/icons is Phosphor, so Phosphor imported directly is a plain row to show the wrapper cost.

Measured on Node 26.15.1 (Darwin 27.2.0 arm64, Apple M2 Max (12 cores)) · @arki/bench 0.2.2 (mitata 1.0.34) · publish, seed 1592639052 · commit 96e8ff3346 · 2026-12-25.

Versions: @arki/bench 0.2.2 · @arki/icons 0.2.3 · @phosphor-icons/react 2.1.10 · lucide-react 1.96.0 · mitata 1.0.34 · react-icons 5.7.0.

### 1 icon

Rows marked *different contract* do other work: they are measured and shown, never ranked.

| Library | Version | JS+CSS gzip | brotli | raw | Budget (gzip) | vs @arki/icons |
| --- | --- | --: | --: | --: | --- | --- |
| **@arki/icons** | 0.2.3 | 842 B | 752 B | 2.13 kB | 1 kB | baseline |
| @phosphor-icons/react (direct) | 2.1.10 | 843 B | 741 B | 2.13 kB | — | ≈ same |
| lucide-react | 1.96.0 | 1.71 kB | 1.55 kB | 3.51 kB | — | different contract: other drawings, one weight |
| react-icons (fa6) | 5.7.0 | 1.23 kB | 1.09 kB | 2.76 kB | — | different contract: other drawings, one weight |

### 10 common icons

Rows marked *different contract* do other work: they are measured and shown, never ranked.

| Library | Version | JS+CSS gzip | brotli | raw | Budget (gzip) | vs @arki/icons |
| --- | --- | --: | --: | --: | --- | --- |
| **@arki/icons** | 0.2.3 | 7.05 kB | 5.94 kB | 29.1 kB | 8 kB | baseline |
| @phosphor-icons/react (direct) | 2.1.10 | 7.11 kB | 5.95 kB | 29.1 kB | — | ≈ same |
| lucide-react | 1.96.0 | 2.44 kB | 2.19 kB | 5.57 kB | — | different contract: other drawings, one weight |
| react-icons (fa6) | 5.7.0 | 2.72 kB | 2.33 kB | 7.08 kB | — | different contract: other drawings, one weight |

check, x, menu, search, user, settings, home, arrow-right, trash, plus.

**Notes**

- Only Phosphor draws the same icons as @arki/icons. Lucide and Font Awesome draw other shapes and ship one style per icon, so they are measured but never ranked (`differs`).
- Phosphor components carry all six weights (thin to duotone) in each icon, so they are larger per icon than single-weight libraries.
- react-icons is measured through its Font Awesome 6 set (`react-icons/fa6`), the set most guides show first.
- Sizes are minified, tree-shaken, with react left out, for the browser.

**Provenance**

- command: `arki-bench run --profile publish`
- profile: publish
- packages: @arki/bench 0.2.2, @arki/bench 0.2.2, @arki/icons 0.2.3, @phosphor-icons/react 2.1.10, lucide-react 1.96.0, mitata 1.0.34, react-icons 5.7.0
- machine: Darwin 27.2.0 arm64, Apple M2 Max (12 cores), 96 GB RAM
- source commit: 96e8ff3346965a3a9a31d2454b1af32e91de35ed

provenance: 96e8ff3346965a3a9a31d2454b1af32e91de35ed

Reproduce: `bunx arki-bench run --profile publish` in the package directory.

<!-- bench:meta {"schema":1,"suite":"@arki/icons","specHash":"e7708cf7a5281c3b","profile":"publish","date":"2026-12-25T13:17:10.372Z","harness":"0.2.2"} -->
<!-- bench:end -->
