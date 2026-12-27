# Runtime support

Where @arki/money is tested: Node 20+, Bun, Deno, modern browsers and React Native on Hermes V1 (React Native 0.86).

On Hermes for Apple platforms, `Intl.NumberFormat` has no `formatToParts` and formats number strings through a float. So `parseMoney` with a `locale` throws `UnsupportedFeatureError` (pass `symbols` instead), `formatMoneyToParts` throws, and `formatMoney` is exact up to 15 significant digits and throws beyond. Arithmetic, allocation, conversion, Stripe units and JSON work everywhere.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | pass   | v22.13.1              | 2026-11-05 |
| bun     | pass   | 1.4.2                 | 2026-11-05 |
| deno    | pass   | 2.9.8                 | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17     | 2026-11-05 |

<!-- runtimes:end -->
