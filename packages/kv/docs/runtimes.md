# Runtime support

Node, Bun and Deno on a server. The client uses `ioredis` and `@keyv/redis`, which need sockets. It does not run in a browser or Hermes. `@arki/kv/errors` has no Redis import.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | n/a | - | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->

To run the check yourself: `bun run test:runtimes` in the package folder.
