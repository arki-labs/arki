# Runtime support

`@arki/schedule` ships compiled JavaScript in `dist/` and runs on plain Node 22.12 or newer, Bun and Deno.

The in-process runtime uses timers. Durable schedules also need Redis, through `@arki/queue`. With `clock: 'host'` the runtime arms no timers, and the host calls `trigger`.

<!-- runtimes:start -->

| Runtime | Result | Version tested | Date (UTC) |
| ------- | ------ | -------------- | ---------- |
| node    | pass   | v22.13.1       | 2026-11-05 |
| bun     | pass   | 1.4.2          | 2026-11-05 |
| deno    | pass   | 2.9.8          | 2026-11-05 |
| browser | n/a    | -              | 2026-11-05 |
| hermes  | n/a    | -              | 2026-11-05 |

<!-- runtimes:end -->

To run the check yourself: `bun run test:runtimes` in the package folder.
