# @arki/date: runtime support details

Runs on Node 22+, Bun, Deno, browsers and edge runtimes: ECMAScript and `Intl` only. The `temporal-polyfill` package hands back the runtime's native `Temporal` where one exists (Node 26, Chrome 144, Firefox 139). Where it does not, it adds about 19 kB gzipped.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | pass | V1 250829098.0.17 | 2026-11-05 |
<!-- runtimes:end -->
