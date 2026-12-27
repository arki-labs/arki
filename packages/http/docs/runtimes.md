# Runtime support

| Entry | Node | Bun | Deno | Browser | Hermes |
| --- | --- | --- | --- | --- | --- |
| `@arki/http/client` | yes | yes | yes | yes | yes (needs `AbortController` and `fetch`) |
| `@arki/http` (server) | yes | yes | no | no | no |
| `@arki/http/dot` | yes | yes | no | no | no |

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | pass | V1 250829098.0.17 | 2026-11-05 |
<!-- runtimes:end -->
