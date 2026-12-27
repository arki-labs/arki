# Runtime support

The memory pubsub runs on Node, Bun, Deno, browsers and React Native (Hermes). The Postgres, SQLite and Redis integrations need their client and a server runtime.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | pass   | v22.13.1              | 2026-11-05 |
| bun     | pass   | 1.4.2                 | 2026-11-05 |
| deno    | pass   | 2.9.8                 | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17     | 2026-11-05 |

<!-- runtimes:end -->

To run the check yourself: `bun run test:runtimes` in the package folder. The Hermes leg needs `HERMES_BIN` set to a Hermes binary.
