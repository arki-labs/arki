# Runtime support

It runs on Node, Bun and Deno. `main(argv, io)` writes only to the `io`
functions you pass and never exits the process. `run(program)` reads
`process.argv`, wires stdout, stderr, the terminal and `SIGINT`/`SIGTERM`,
each runtime.

<!-- runtimes:start -->

| Runtime | Result | Version tested | Date (UTC) |
| ------- | ------ | -------------- | ---------- |
| node    | pass   | v22.13.1       | 2026-11-05 |
| bun     | pass   | 1.4.2          | 2026-11-05 |
| deno    | pass   | 2.9.8          | 2026-11-05 |
| browser | n/a    | -              | 2026-11-05 |
| hermes  | n/a    | -              | 2026-11-05 |

<!-- runtimes:end -->
