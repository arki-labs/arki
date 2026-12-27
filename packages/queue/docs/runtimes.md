# Runtime support

`@arki/queue` ships compiled JavaScript in `dist/` and runs on plain Node 22.12 or newer, Bun and Deno. Which lane needs what:

| Lane                        | Needs                                                                |
| --------------------------- | -------------------------------------------------------------------- |
| `q.createQueue` (BullMQ)    | A Redis server that BullMQ supports, and Node 22.12 or newer, or Bun |
| `@arki/queue/runtime-local` | Node 22.12 or newer, or Bun. PGlite holds the data                   |
| `@arki/queue/outbox`        | The `@arki/journal` tables in Postgres or PGlite                     |

Debug logs use the `arki:queue` category. Show them with `DEBUG=arki:queue`.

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
