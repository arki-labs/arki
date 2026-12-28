# Runtime support


- **Node 22+, Bun, Deno, browsers**: everything, verified by the test suite and a smoke run of the built package in each runtime.
- **React Native (Hermes V1)**: everything runs. Two `Intl` gaps shape formatting and parsing:
  - Hermes formats decimal text through a double. `Decimal` values are rounded exactly first, so anything up to 15 shown digits (every normal amount) prints exactly; more throws `UnsupportedFeatureError` instead of printing a wrong digit. Compact notation accepts whole numbers only.
  - Hermes on iOS has no `formatToParts`, so locale parsing throws `UnsupportedFeatureError`; pass `symbols` to parse without `Intl`.
  - A non-default `rounding` mode throws `UnsupportedFeatureError`.
- Pure ESM, no runtime-specific globals; the lint config rejects any `node:*`/`bun:*` import or `process`/`Buffer` use in library code.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | pass   | v22.13.1              | 2026-11-05 |
| bun     | pass   | 1.4.2                 | 2026-11-05 |
| deno    | pass   | 2.9.8                 | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17     | 2026-11-05 |

<!-- runtimes:end -->
