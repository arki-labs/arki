# @arki/icons: runtime support details

Runs in the browser and on the server as compiled JavaScript. `@arki/icons/spinners` needs a bundler, because `react-spinners` is CommonJS without named exports. Hermes is not claimed: the package targets web React.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | n/a | - | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->
